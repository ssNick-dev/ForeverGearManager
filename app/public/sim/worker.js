// Runs the WoWSims Forever simulator (lib.wasm, WoWSims' own Go code) off the page's thread.
// The page compiles lib.wasm once and hands every worker the compiled module.
// Messages in:  { module } once, then { id, request } with a RaidSimRequest as protobuf JSON text.
// Messages out: { ready: true }, then { id, result } with a RaidSimResult as JSON text, or { id, error }.
importScripts('wasm_exec.js')

let ready
self.onmessage = (event) => {
  const data = event.data
  if (data.module) {
    ready = new Promise((resolve, reject) => {
      self.wasmready = resolve
      const go = new Go()
      WebAssembly.instantiate(data.module, go.importObject).then((instance) => go.run(instance), reject)
    })
    ready.then(() => self.postMessage({ ready: true }), (error) => self.postMessage({ error: String(error) }))
    return
  }
  ready.then(() => {
    try {
      const result = self.raidSimJson(data.request)
      if (typeof result !== 'string') throw new Error('The simulator could not read the request.')
      self.postMessage({ id: data.id, result })
    } catch (error) {
      self.postMessage({ id: data.id, error: String(error && error.message ? error.message : error) })
    }
  })
}
