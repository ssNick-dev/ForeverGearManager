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

/** Megabytes of the simulator downloaded so far; called while it loads for the first time. */
export type DownloadListener = (megabytes: number) => void

function loadModule(onDownload?: DownloadListener): Promise<WebAssembly.Module> {
  modulePromise ??= fetch(`${BASE}lib.wasm`).then(async (r) => {
    if (!r.ok) throw new Error(`Could not download the simulator (${r.status}).`)
    if (typeof WebAssembly === 'undefined') throw new Error('This browser cannot run WebAssembly, which the simulator needs.')
    let bytes: ArrayBuffer
    if (r.body) {
      const reader = r.body.getReader()
      const parts: Uint8Array[] = []
      let size = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        parts.push(value)
        size += value.length
        onDownload?.(size / 1e6)
      }
      const all = new Uint8Array(size)
      let at = 0
      for (const part of parts) {
        all.set(part, at)
        at += part.length
      }
      bytes = all.buffer
    } else bytes = await r.arrayBuffer()
    return WebAssembly.compile(bytes)
  })
  modulePromise.catch(() => (modulePromise = undefined))
  return modulePromise
}

/** Starts fetching the simulator ahead of the first run. */
export function warmSimulator(): void {
  loadModule().catch(() => undefined)
  loadSimDb().catch(() => undefined)
}

/** The message of the error a cancelled run ends with. */
export const CANCELLED = 'Cancelled.'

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
export function runSims(
  jobs: SimJob[],
  onProgress?: (finished: number) => void,
  options: { onDownload?: DownloadListener; onStarted?: () => void; quietLimitMs?: number } = {},
): SimRun {
  const workers: Worker[] = []
  let cancelled = false
  let stop: (error: Error) => void = () => undefined
  const stopped = new Promise<never>((_, reject) => (stop = reject))
  stopped.catch(() => undefined)
  const cancel = () => {
    cancelled = true
    for (const worker of workers) worker.terminate()
    stop(new Error(CANCELLED))
  }
  // A worker that says nothing for this long is taken to be stuck.
  const quietLimit = options.quietLimitMs ?? 120_000
  const work = (async () => {
    const module = await loadModule(options.onDownload)
    if (cancelled) throw new Error(CANCELLED)
    const results: Record<string, unknown>[] = new Array(jobs.length)
    const count = Math.max(1, Math.min(jobs.length, 4, Math.floor((navigator.hardwareConcurrency || 2) / 2)))
    let next = 0
    let finished = 0
    await Promise.all(
      Array.from({ length: count }, () => {
        let watchdog: ReturnType<typeof setTimeout> | undefined
        return new Promise<void>((resolve, reject) => {
          const worker = new Worker(`${BASE}worker.js`)
          workers.push(worker)
          const watch = () => {
            clearTimeout(watchdog)
            watchdog = setTimeout(
              () => reject(new Error(`The simulator gave no answer for ${Math.round(quietLimit / 1000)} seconds, so it was stopped.`)),
              quietLimit,
            )
          }
          const send = () => {
            if (next >= jobs.length) {
              clearTimeout(watchdog)
              worker.terminate()
              resolve()
              return
            }
            const id = next++
            worker.postMessage({ id, request: JSON.stringify(jobs[id].request) })
            watch()
          }
          worker.onerror = (event) => reject(new Error(event.message || 'The simulator stopped unexpectedly.'))
          worker.onmessage = (event: MessageEvent<{ ready?: boolean; id?: number; result?: string; error?: string }>) => {
            const data = event.data
            if (data.ready) options.onStarted?.()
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
          watch()
        }).finally(() => clearTimeout(watchdog))
      }),
    )
    return results
  })()
  const done = Promise.race([work, stopped])
  done.catch(() => undefined).finally(() => {
    cancelled = true
    for (const worker of workers) worker.terminate()
  })
  return { done, cancel }
}
