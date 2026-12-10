// Starts WoWSims Forever's simulator, compiled from Go to WebAssembly
// (scripts/build_sim.sh). Go's wasm_exec.js must already have run, so that
// globalThis.Go exists. Works in a browser worker and in Node (tests).

export interface SimApi {
  /** A RaidSimRequest in protojson in, a RaidSimResult in protojson out. */
  raidSimJson(request: string): string
  /** A ComputeStatsRequest in protojson in, a ComputeStatsResult in protojson out. */
  computeStatsJson(request: string): string
}

interface GoRuntime {
  importObject: WebAssembly.Imports
  run(instance: WebAssembly.Instance): Promise<void>
}

export async function startSim(wasm: BufferSource | Response | WebAssembly.Module): Promise<SimApi> {
  const scope = globalThis as unknown as Record<string, unknown>
  const Go = scope.Go as (new () => GoRuntime) | undefined
  if (!Go) throw new Error('wasm_exec.js has not been loaded')
  const go = new Go()
  const ready = new Promise<void>((resolve) => {
    // The sim calls wasmready() once it has registered its functions (sim/wasm/main.go).
    scope.wasmready = () => resolve()
  })
  const instance =
    wasm instanceof WebAssembly.Module
      ? await WebAssembly.instantiate(wasm, go.importObject)
      : wasm instanceof Response
        ? (await WebAssembly.instantiateStreaming(wasm, go.importObject)).instance
        : (await WebAssembly.instantiate(wasm, go.importObject)).instance
  void go.run(instance)
  await ready
  const call = (name: string) => (request: string) => {
    const out = (scope[name] as (r: string) => string | null)(request)
    if (typeof out !== 'string') throw new Error(`${name} could not read the request`)
    return out
  }
  return { raidSimJson: call('raidSimJson'), computeStatsJson: call('computeStatsJson') }
}
