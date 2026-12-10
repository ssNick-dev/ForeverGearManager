// Runs gear sets through the WoWSims Forever simulator in background workers.
// The simulator (public/sim/lib.wasm) and its database slice are only fetched
// the first time a simulation is asked for.

import type { SimDb } from '../engine/simRequest'

const BASE = `${import.meta.env.BASE_URL}sim/`

let dbPromise: Promise<SimDb> | undefined
let modulePromise: Promise<WebAssembly.Module> | undefined

export function loadSimDb(): Promise<SimDb> {
  dbPromise ??= fetch(`${BASE}simdb.json`).then((r) => {
    if (!r.ok) throw new Error(`Could not load the simulator's database (${r.status}).`)
    return r.json() as Promise<SimDb>
  })
  dbPromise.catch(() => (dbPromise = undefined))
  return dbPromise
}

function loadModule(): Promise<WebAssembly.Module> {
  modulePromise ??= fetch(`${BASE}lib.wasm`).then(async (r) => {
    if (!r.ok) throw new Error(`Could not load the simulator (${r.status}).`)
    return WebAssembly.compile(await r.arrayBuffer())
  })
  modulePromise.catch(() => (modulePromise = undefined))
  return modulePromise
}

export interface SimJob {
  /** RaidSimRequest as protobuf JSON. */
  request: unknown
}

export interface SimRun {
  /** One RaidSimResult (parsed JSON) per job, in the jobs' order. */
  done: Promise<Record<string, unknown>[]>
  cancel: () => void
}

/**
 * Simulates every job, a few at a time. Each worker holds its own copy of the
 * simulator, so their number is kept small.
 */
export function runSims(jobs: SimJob[], onProgress?: (finished: number) => void): SimRun {
  const workers: Worker[] = []
  let cancelled = false
  const cancel = () => {
    cancelled = true
    for (const worker of workers) worker.terminate()
  }
  const done = (async () => {
    const module = await loadModule()
    if (cancelled) throw new Error('Cancelled.')
    const results: Record<string, unknown>[] = new Array(jobs.length)
    const count = Math.max(1, Math.min(jobs.length, 4, Math.floor((navigator.hardwareConcurrency || 2) / 2)))
    let next = 0
    let finished = 0
    await Promise.all(
      Array.from({ length: count }, () => {
        return new Promise<void>((resolve, reject) => {
          const worker = new Worker(`${BASE}worker.js`)
          workers.push(worker)
          const send = () => {
            if (next >= jobs.length) {
              worker.terminate()
              resolve()
              return
            }
            const id = next++
            worker.postMessage({ id, request: JSON.stringify(jobs[id].request) })
          }
          worker.onerror = (event) => reject(new Error(event.message || 'The simulator stopped unexpectedly.'))
          worker.onmessage = (event: MessageEvent<{ ready?: boolean; id?: number; result?: string; error?: string }>) => {
            const data = event.data
            if (data.error !== undefined) {
              reject(new Error(data.error))
              return
            }
            if (data.id !== undefined && data.result !== undefined) {
              results[data.id] = JSON.parse(data.result)
              onProgress?.(++finished)
            }
            send()
          }
          worker.postMessage({ module })
        })
      }),
    )
    return results
  })()
  done.catch(() => undefined).finally(() => {
    for (const worker of workers) worker.terminate()
  })
  return { done, cancel }
}
