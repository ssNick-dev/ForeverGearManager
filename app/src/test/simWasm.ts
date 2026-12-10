// Test helper: runs the simulator the site ships (public/sim/lib.wasm) under Node.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

type SimGlobals = { computeStatsJson: (json: string) => string; raidSimJson: (json: string) => string | null }

let started: Promise<SimGlobals> | undefined

export function simulator(): Promise<SimGlobals> {
  started ??= new Promise((resolve, reject) => {
    const g = globalThis as any
    // The simulator logs each stats request in full; keep that out of the test output.
    g.fs ??= {
      constants: { O_WRONLY: -1, O_RDWR: -1, O_CREAT: -1, O_TRUNC: -1, O_APPEND: -1, O_EXCL: -1, O_DIRECTORY: -1 },
      writeSync: (_fd: number, buf: Uint8Array) => buf.length,
      write: (_fd: number, buf: Uint8Array, _o: number, _l: number, _p: unknown, cb: (e: null, n: number) => void) => cb(null, buf.length),
    }
    createRequire(import.meta.url)('../../public/sim/wasm_exec.js')
    const go = new g.Go()
    g.wasmready = () => resolve(g as SimGlobals)
    WebAssembly.instantiate(readFileSync(new URL('../../public/sim/lib.wasm', import.meta.url)), go.importObject).then(
      (r) => go.run((r as unknown as WebAssembly.WebAssemblyInstantiatedSource).instance),
      reject,
    )
  })
  return started
}
