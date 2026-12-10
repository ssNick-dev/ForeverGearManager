// One copy of WoWSims Forever's simulator, run off the page's thread.
// The page sends { id, base, module, request } and gets back { id, result } or
// { id, error }. The page compiles the WebAssembly once and hands the compiled
// module to every worker, so it is downloaded once.

import { startSim, type SimApi } from './wasm'

let sim: Promise<SimApi> | undefined

async function load(base: string, module: WebAssembly.Module): Promise<SimApi> {
  // wasm_exec.js is Go's own loader; it is a plain script that sets globalThis.Go.
  await import(/* @vite-ignore */ new URL('wasm_exec.js', base).href)
  return startSim(module)
}

self.onmessage = async (event: MessageEvent<{ id: number; base: string; module: WebAssembly.Module; request: string }>) => {
  const { id, base, module, request } = event.data
  try {
    sim ??= load(base, module)
    const api = await sim
    self.postMessage({ id, result: api.raidSimJson(request) })
  } catch (error) {
    sim = undefined
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  }
}
