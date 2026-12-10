import { existsSync, readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import buffData from '../data/buffs.json'
import simDefaults from '../data/simDefaults.json'
import weights from '../data/weights.json'
import { talentsFromString } from '../engine/modifiers'
import { equippedSet, itemsByUid, SET_SLOTS } from '../engine/sets'
import { parseImport } from '../lib/importer'
import { readOutcome } from '../sim/client'
import { buildRequest, canSim, itemSpec, simPresets } from '../sim/request'
import { startSim, type SimApi } from '../sim/wasm'

const raw = parseImport(readFileSync(new URL('./fixtures/nightelf-warrior-60-v0.1.4.txt', import.meta.url), 'utf8'))[0]
// The 0.1.4 export predates talents; these are the character's own, from the WowSims Exporter (see modifiers.test.ts).
const live = { ...raw, talents: talentsFromString('WARRIOR', '02-0505010501-250033120301021351') }
const byUid = itemsByUid(live.items)
type Player = Record<string, any>
const playerOf = (request: Record<string, any>): Player => request.raid.parties[0].players[0]

describe('sim request', () => {
  it('has a rotation for every Warrior stat weight preset, and comes from the same WoWSims commit as the game data', () => {
    const warrior = (weights as { classes: Record<string, { id: string }[]> }).classes.WARRIOR
    for (const preset of warrior) expect([preset.id, canSim('WARRIOR', preset.id)]).toEqual([preset.id, true])
    expect(Object.keys(simPresets('WARRIOR')).sort()).toEqual(warrior.map((p) => p.id).sort())
    expect(simDefaults.source).toBe(buffData.source)
    expect(canSim('MAGE', 'fire.pre-bis')).toBe(false)
  })

  it('lays the gear out in WoWSims slot order with enchants', () => {
    const { request } = buildRequest(live, equippedSet(live), byUid, 'protection.pre-bis-balanced', { iterations: 10, seed: 1 })
    const items = playerOf(request).equipment.items
    expect(items).toHaveLength(SET_SLOTS.length)
    const worn = equippedSet(live)
    SET_SLOTS.forEach((slot, i) => expect(items[i]).toEqual(itemSpec(byUid.get(worn[slot.id]!))))
    // Head 226869 has no enchant; Iceblade Hacker 13952 carries Crusader (1900).
    expect(items[0]).toEqual({ id: 226869 })
    expect(items[14]).toEqual({ id: 13952, enchant: 1900 })
  })

  it('puts each buff where WoWSims takes it and names the ones it cannot take', () => {
    const { request, skipped } = buildRequest(live, equippedSet(live), byUid, 'protection.pre-bis-balanced', { iterations: 10, seed: 1 })
    expect(request.raid).toMatchObject({ buffs: { powerWordFortitude: true, markOfTheWild: true }, tanks: [{ type: 'Player', index: 0 }] })
    // Blessing of Kings on the character is Greater Blessing of Kings to the sim.
    expect(playerOf(request).buffs).toEqual({ greaterBlessingOfKings: true })
    expect(playerOf(request).talentsString).toBe('02-0505010501-250033120301021351')
    expect(playerOf(request).race).toBe('RaceNightElf')
    // Might of Stormwind is a Forever world buff WoWSims does not have; Find Minerals changes nothing.
    expect(skipped).toEqual(['Might of Stormwind'])
  })

  it('takes consumables by item id', () => {
    const flask = buffData.groups.find((g) => g.id === 'flask')!.items[0] as { id: number; item: number }
    const elixir = buffData.groups.find((g) => g.id === 'elixir')!.items[0] as { id: number; item: number }
    const fed = { ...live, auras: [{ id: flask.id }, { id: elixir.id }] }
    const { request } = buildRequest(fed, equippedSet(live), byUid, 'dps.pre-bis-fury', { iterations: 10, seed: 1 })
    expect(playerOf(request).consumables).toEqual({ flaskId: flask.item, elixirIds: [elixir.item] })
    expect(playerOf(request).dpsWarrior.options.classOptions.defaultStance).toBe('WarriorStanceBerserker')
    expect(request.raid.tanks).toEqual([])
  })
})

// The simulator itself is built by scripts/build_sim.sh (the deploy workflow runs it first).
const WASM = new URL('../../public/sim/lib.wasm', import.meta.url)
const built = existsSync(WASM)
if (!built && process.env.CI) throw new Error('public/sim/lib.wasm is missing: run scripts/build_sim.sh')

describe.skipIf(!built)('WoWSims simulator compiled to WebAssembly', () => {
  let sim: SimApi
  beforeAll(async () => {
    await import(new URL('../../public/sim/wasm_exec.js', import.meta.url).pathname)
    sim = await startSim(readFileSync(WASM))
  }, 60000)

  it("matches WoWSims' own test results to the last digit", () => {
    // The request WoWSims' test suite builds for TestProtectionWarrior-Settings-Orc-prebis_balanced-DefaultTalents-
    // Protection-default-FullBuffs-0.0yards-LongSingleTarget, dumped as protojson; the numbers are its line in
    // sim/warrior/protection/TestProtectionWarrior.results at wowsims/forever@b228273.
    const request = readFileSync(new URL('./fixtures/sim/prot-prebis-balanced-long-single.request.json', import.meta.url), 'utf8')
    const outcome = readOutcome(sim.raidSimJson(request))
    expect(outcome.dps.avg).toBeCloseTo(647.08363, 4)
    expect(outcome.tps.avg).toBeCloseTo(2156.24607, 4)
    expect(outcome.dtps.avg).toBeCloseTo(302.87346, 4)
  })

  it("gives the character the same sheet as the game, from the app's request", () => {
    const { request } = buildRequest(live, equippedSet(live), byUid, 'protection.pre-bis-balanced', { iterations: 10, seed: 1 })
    // The export's sheet was taken without the warrior's own Battle Shout up, which the sim casts.
    playerOf(request).protectionWarrior.options.classOptions.useBattleShout = false
    const result = JSON.parse(sim.computeStatsJson(JSON.stringify({ raid: request.raid, encounter: request.encounter })))
    const { stats, pseudoStats } = result.raidStats.parties[0].players[0].finalStats
    const sheet = live.sheet as Record<string, number>
    // Stat and PseudoStat indexes from proto/common.proto.
    expect([stats[0], stats[1], stats[2], stats[3], stats[13]]).toEqual([sheet.strength, sheet.agility, sheet.stamina, sheet.intellect, sheet.spirit])
    expect(stats[14]).toBe(sheet.attackPower)
    expect(stats[27]).toBe(sheet.armor)
    // Might of Stormwind's +300 health is observed in the game (stat-validation) and not in WoWSims.
    expect(stats[29] + 300).toBe(sheet.healthMax)
    // The sheet's block value adds Strength x 0.05 - 1 to the gear's (validate.ts); the sim adds it in combat.
    expect(Math.floor(stats[24] + sheet.strength * pseudoStats[23] - 1)).toBe(sheet.blockValue)
    for (const [index, key] of [[4, 'dodge'], [5, 'parry'], [16, 'block'], [14, 'crit'], [27, 'expertise']] as const) {
      expect([key, Math.round(pseudoStats[index] * 100) / 100]).toEqual([key, sheet[key]])
    }
  })

  it('runs a whole fight for the character', () => {
    const { request } = buildRequest(live, equippedSet(live), byUid, 'protection.pre-bis-balanced', { iterations: 20, seed: 7 })
    const outcome = readOutcome(sim.raidSimJson(JSON.stringify(request)))
    expect(outcome.iterations).toBe(20)
    expect(outcome.tps.avg).toBeGreaterThan(0)
    expect(outcome.dtps.avg).toBeGreaterThan(0)
    // The same seed gives the same answer.
    expect(readOutcome(sim.raidSimJson(JSON.stringify(request))).tps.avg).toBe(outcome.tps.avg)
  })
})

describe('ranking by sim result', () => {
  const outcome = (dps: number, tps: number, tmi: number, stdev = 10, iterations = 1000) => ({
    dps: { avg: dps, stdev }, tps: { avg: tps, stdev }, dtps: { avg: 0, stdev: 0 }, tmi: { avg: tmi, stdev }, death: 0, iterations,
  })

  it('ranks damage and threat high first, TMI low first, and puts missing results last', async () => {
    const { rankOrder } = await import('../sim/ranking')
    const list = [outcome(300, 1000, 5), undefined, outcome(350, 900, 3), outcome(320, 1100, 7)]
    expect(rankOrder(list, 'dps')).toEqual([2, 3, 0, 1])
    expect(rankOrder(list, 'tps')).toEqual([3, 0, 2, 1])
    expect(rankOrder(list, 'tmi')).toEqual([2, 0, 3, 1])
  })

  it('says when the top two are within the margin', async () => {
    const { margin, tooCloseToCall, defaultRankBy } = await import('../sim/ranking')
    expect(margin({ avg: 0, stdev: 10 }, 100)).toBeCloseTo(1.96)
    expect(tooCloseToCall(outcome(300, 0, 0), outcome(301, 0, 0), 'dps')).toBe(true)
    expect(tooCloseToCall(outcome(300, 0, 0), outcome(310, 0, 0), 'dps')).toBe(false)
    expect(defaultRankBy('protection')).toBe('tps')
    expect(defaultRankBy('dps')).toBe('dps')
  })
})
