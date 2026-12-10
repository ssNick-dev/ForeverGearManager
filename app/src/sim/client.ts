// Runs sim requests on a few workers, each with its own copy of the simulator.

export interface Metric {
  avg: number
  /** Standard deviation over the iterations. */
  stdev: number
}

export interface SimOutcome {
  dps: Metric
  tps: Metric
  dtps: Metric
  /** Theck-Meloree Index: the percent of health to expect lost in a 6-second burst (WoWSims' wording). Lower is safer. */
  tmi: Metric
  /** Share of iterations the character died in, 0 to 1. */
  death: number
  iterations: number
}

const metric = (m: { avg?: number; stdev?: number } | undefined): Metric => ({ avg: m?.avg ?? 0, stdev: m?.stdev ?? 0 })

/** Reads a RaidSimResult (protojson) for the first player. */
export function readOutcome(json: string): SimOutcome {
  const result = JSON.parse(json)
  if (result.error?.message) throw new Error(result.error.message)
  const player = result.raidMetrics?.parties?.[0]?.players?.[0]
  if (!player) throw new Error('The sim returned no result for the character')
  return {
    dps: metric(player.dps),
    tps: metric(player.threat),
    dtps: metric(player.dtps),
    tmi: metric(player.tmi),
    death: player.chanceOfDeath ?? 0,
    iterations: result.iterationsDone ?? 0,
  }
}

/** The sim files sit in public/sim beside the page. */
function simBase(): string {
  return new URL('sim/', document.baseURI).href
}

let pool: Worker[] = []
let nextId = 1
let compiled: Promise<WebAssembly.Module> | undefined

/** The simulator, downloaded and compiled once for every worker. */
function simModule(): Promise<WebAssembly.Module> {
  compiled ??= (async () => {
    const url = new URL('lib.wasm', simBase()).href
    try {
      return await WebAssembly.compileStreaming(fetch(url))
    } catch {
      // A server that does not send application/wasm cannot stream; read the bytes instead.
      const response = await fetch(url)
      if (!response.ok) throw new Error(`Could not download the simulator (${response.status})`)
      return WebAssembly.compile(await response.arrayBuffer())
    }
  })()
  compiled.catch(() => {
    compiled = undefined
  })
  return compiled
}

function workers(count: number): Worker[] {
  while (pool.length < count) pool.push(new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' }))
  return pool.slice(0, count)
}

function runOn(worker: Worker, module: WebAssembly.Module, request: string): Promise<SimOutcome> {
  const id = nextId++
  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent<{ id: number; result?: string; error?: string }>) => {
      if (event.data.id !== id) return
      worker.removeEventListener('message', onMessage)
      if (event.data.error !== undefined) reject(new Error(event.data.error))
      else {
        try {
          resolve(readOutcome(event.data.result!))
        } catch (error) {
          reject(error)
        }
      }
    }
    worker.addEventListener('message', onMessage)
    worker.postMessage({ id, base: simBase(), module, request })
  })
}

/**
 * Sims every request, a few at a time, and calls `onResult` as each one ends.
 * Resolves when all are done.
 */
export async function runSims(
  requests: string[],
  onResult: (index: number, outcome: SimOutcome | Error) => void,
): Promise<void> {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2
  // Each copy of the simulator holds its own memory, so a handful is plenty.
  let module: WebAssembly.Module
  try {
    module = await simModule()
  } catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error))
    requests.forEach((_, index) => onResult(index, failure))
    return
  }
  const list = workers(Math.max(1, Math.min(4, cores - 1, requests.length)))
  let next = 0
  await Promise.all(
    list.map(async (worker) => {
      while (next < requests.length) {
        const index = next++
        try {
          onResult(index, await runOn(worker, module, requests[index]))
        } catch (error) {
          onResult(index, error instanceof Error ? error : new Error(String(error)))
        }
      }
    }),
  )
}

/** Stops the workers, e.g. to cancel a run. They start again on the next run. */
export function stopSims(): void {
  for (const worker of pool) worker.terminate()
  pool = []
}
