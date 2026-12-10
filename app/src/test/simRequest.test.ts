import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { withPlannedBuffs } from '../engine/buffPlan'
import { enchantIdOf } from '../lib/stats'
import { equippedSet, itemsByUid, SET_SLOTS, statLines } from '../engine/sets'
import { buildSimRequest, margin, rankValue, readSimResult, simSetups, type SimDb } from '../engine/simRequest'
import { withPlannedTalents } from '../engine/talentPlan'
import { parseImport } from '../lib/importer'
import { simulator } from './simWasm'

const live = parseImport(readFileSync(new URL('./fixtures/nightelf-warrior-60-v0.1.4.txt', import.meta.url), 'utf8'))[0]
const db = JSON.parse(readFileSync(new URL('../../public/sim/simdb.json', import.meta.url), 'utf8')) as SimDb
const defaults = JSON.parse(readFileSync(new URL('../data/simDefaults.json', import.meta.url), 'utf8'))
// The character's real talents (WowSims Exporter) and the buffs on it that WoWSims has a setting for:
// Mark of the Wild, Power Word: Fortitude and Blessing of Kings.
const TALENTS = '02-0505010501-250033120301021351'
const BUFFS = [9885, 10938, 20217]
const worn = equippedSet(live)
const protection = simSetups(live).find((s) => s.id === 'warrior-protection')!
const build = (iterations = 1) =>
  buildSimRequest({ snapshot: live, set: worn, setup: protection, talents: TALENTS, buffs: BUFFS, db, iterations, seed: 42 })

describe('WoWSims simulation request', () => {
  it('offers the Warrior setups and none for a class WoWSims is not set up for here', () => {
    expect(simSetups(live).map((s) => s.id)).toEqual(['warrior-protection', 'warrior-fury', 'warrior-fury-2h', 'warrior-arms'])
    expect(simSetups({ ...live, character: { ...live.character, class: 'MAGE' } })).toEqual([])
  })

  it('describes the character: race, class, every worn item with its enchant, talents and buffs', () => {
    const { request, notes } = build()
    const raid = request.raid as any
    const player = raid.parties[0].players[0]
    const byUid = itemsByUid(live.items)
    expect(player.race).toBe(defaults.races.RaceNightElf)
    expect(player.class).toBe(defaults.classes.ClassWarrior)
    expect(player.talentsString).toBe(TALENTS)
    expect(player.equipment.items).toHaveLength(SET_SLOTS.length)
    SET_SLOTS.forEach((slot, index) => {
      const item = byUid.get(worn[slot.id] ?? '')
      expect(player.equipment.items[index].id, slot.id).toBe(item?.itemId)
      expect(player.equipment.items[index].enchant, slot.id).toBe(enchantIdOf(item?.link))
    })
    // The simulator carries no database: every item and enchant it is asked about comes along.
    for (const item of player.equipment.items) {
      expect(player.database.items.some((row: any) => row.id === item.id)).toBe(true)
      if (item.enchant) expect(player.database.enchants.some((row: any) => row.effectId === item.enchant)).toBe(true)
    }
    expect(raid.buffs).toEqual({ markOfTheWild: true, powerWordFortitude: true })
    expect(player.buffs).toEqual({ greaterBlessingOfKings: true })
    expect(raid.tanks).toEqual([{ type: 'Player', index: 0 }])
    expect(raid.parties).toHaveLength(5)
    expect(notes).toEqual([])
  })

  it('says which buffs the simulator has no setting for', () => {
    const { notes } = buildSimRequest({ snapshot: live, set: worn, setup: protection, talents: TALENTS, buffs: [...BUFFS, 460939], db, iterations: 1, seed: 1 })
    expect(notes).toEqual(['Not simulated, because WoWSims has no setting for it: Might of Stormwind.'])
  })

  it('puts consumables in by item id and brings their database rows', () => {
    const mongoose = 13452 // Elixir of the Mongoose, an item id in WoWSims' consumables
    const row = (JSON.parse(readFileSync(new URL('../data/buffs.json', import.meta.url), 'utf8')).groups as any[])
      .flatMap((g) => g.items)
      .find((i) => i.item === mongoose)
    const { request } = buildSimRequest({ snapshot: live, set: worn, setup: protection, talents: TALENTS, buffs: [row.id], db, iterations: 1, seed: 1 })
    const player = (request.raid as any).parties[0].players[0]
    expect(player.consumables.elixirIds).toEqual([mongoose])
    expect(player.database.consumables.map((c: any) => c.id)).toEqual([mongoose])
  })

  it('reads a result and its margin', () => {
    const outcome = readSimResult(
      { raidMetrics: { parties: [{ players: [{ dps: { avg: 400, stdev: 20 }, threat: { avg: 1300, stdev: 50 }, dtps: { avg: 900, stdev: 80 }, chanceOfDeath: 0.25 }] }] } },
      400,
    )
    expect(rankValue(outcome, 'tps')).toBe(1300)
    expect(rankValue(outcome, 'deathChance')).toBe(25)
    expect(margin(outcome.dps, 400)).toBeCloseTo(1.96, 2)
    expect(() => readSimResult({ error: { message: 'bad request' } }, 1)).toThrow('bad request')
  })
})

describe('the simulator itself (WoWSims Forever, compiled to WebAssembly)', () => {
  it('sees the same character as the sheet this app works out', async () => {
    const sim = await simulator()
    const { request } = build()
    const answer = JSON.parse(sim.computeStatsJson(JSON.stringify({ raid: request.raid, encounter: request.encounter })))
    expect(answer.errorResult ?? '').toBe('')
    // Base, gear, talents, buffs and consumables, before anything the rotation does.
    const seen = answer.raidStats.parties[0].players[0].consumesStats
    const sheet = statLines(equippedSet(live), withPlannedBuffs(withPlannedTalents(live, TALENTS), BUFFS), {})
    const mine = (name: string) => sheet.find((l) => l.stat === name)!.value
    const stats = (name: string) => seen.stats[defaults.stats[name]]
    const pseudo = (name: string) => seen.pseudoStats[defaults.pseudoStats[name]]
    expect(stats('StatStrength')).toBe(mine('strength'))
    expect(stats('StatAgility')).toBe(mine('agility'))
    expect(stats('StatStamina')).toBe(mine('stamina'))
    expect(stats('StatIntellect')).toBe(mine('intellect'))
    expect(stats('StatSpirit')).toBe(mine('spirit'))
    expect(stats('StatHealth')).toBe(mine('health'))
    expect(stats('StatArmor')).toBe(mine('armor'))
    expect(pseudo('PseudoStatMeleeHitPercent')).toBeCloseTo(mine('hit'), 2)
    expect(pseudo('PseudoStatMeleeCritPercent')).toBeCloseTo(mine('crit'), 2)
    expect(pseudo('PseudoStatDodgePercent')).toBeCloseTo(mine('dodge'), 2)
    expect(pseudo('PseudoStatParryPercent')).toBeCloseTo(mine('parry'), 2)
    expect(pseudo('PseudoStatBlockPercent')).toBeCloseTo(mine('block'), 2)
    expect(pseudo('PseudoStatExpertisePercent')).toBeCloseTo(mine('expertise'), 2)
  })

  it('runs fights for every setup and gives the same answer for the same seed', async () => {
    const sim = await simulator()
    for (const setup of simSetups(live)) {
      const { request } = buildSimRequest({ snapshot: live, set: worn, setup, talents: TALENTS, buffs: BUFFS, db, iterations: 20, seed: 7 })
      const first = sim.raidSimJson(JSON.stringify(request))
      // null means the simulator rejected a field of the request.
      expect(first, setup.id).not.toBeNull()
      const outcome = readSimResult(JSON.parse(first!), 20)
      expect(outcome.dps.avg, setup.id).toBeGreaterThan(0)
      expect(outcome.tps.avg, setup.id).toBeGreaterThan(0)
      if (setup.tank) expect(outcome.dtps.avg).toBeGreaterThan(0)
      const again = readSimResult(JSON.parse(sim.raidSimJson(JSON.stringify(request))!), 20)
      expect(again.dps.avg).toBe(outcome.dps.avg)
    }
  }, 120000)
})
