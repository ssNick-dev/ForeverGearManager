import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
// @ts-expect-error fengari ships no type declarations
import fengari from 'fengari'

const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari

const addonDir = fileURLToPath(new URL('../../../addon/ForeverGearExport/', import.meta.url))
const mockPath = fileURLToPath(new URL('./wowMock.lua', import.meta.url))

/** Runs the real addon against the mock client and returns Lua's result. */
export function runAddon(script: string): string {
  const L = lauxlib.luaL_newstate()
  lualib.luaL_openlibs(L)
  const sources: Record<string, string> = {
    SRC_MOCK: readFileSync(mockPath, 'utf8'),
    SRC_JSON: readFileSync(addonDir + 'Json.lua', 'utf8'),
    SRC_CORE: readFileSync(addonDir + 'Core.lua', 'utf8'),
  }
  for (const [name, source] of Object.entries(sources)) {
    lua.lua_pushstring(L, to_luastring(source))
    lua.lua_setglobal(L, to_luastring(name))
  }
  const driver = `
    assert(load(SRC_MOCK, "mock"))()
    NS = {}
    assert(load(SRC_JSON, "Json.lua"))("ForeverGearExport", NS)
    assert(load(SRC_CORE, "Core.lua"))("ForeverGearExport", NS)
    ${script}
  `
  if (lauxlib.luaL_dostring(L, to_luastring(driver)) !== lua.LUA_OK) {
    throw new Error(to_jsstring(lua.lua_tostring(L, -1)))
  }
  return to_jsstring(lua.lua_tostring(L, -1))
}
