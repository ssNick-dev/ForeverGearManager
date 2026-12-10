import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { auraModifiers, resolveAuras, resolveTalents, talentModifiers, talentsFromString, talentSummary } from '../engine/modifiers'
import { exportedModifiers, validateSnapshot } from '../engine/validate'
import { equippedSet, statLines } from '../engine/sets'
import { parseImport } from '../lib/importer'
import type { AuraInfo, Snapshot, TalentPoint } from '../lib/types'
import { runAddon } from './runAddon'

// A live level 60 Night Elf Warrior export (build 71346). The export itself
// predates talents and buffs, so they are added here as addon 0.1.4 would
// write them: the talents from the player's talent screenshot and the buffs
// from the buff bar at the moment of export.
const load = (): Snapshot =>
  parseImport(readFileSync(new URL('./fixtures/nightelf-warrior-60-v0.1.3.txt', import.meta.url), 'utf8'))[0]

const TALENTS: TalentPoint[] = [
  { tab: 1, tabName: 'Arms', name: 'Deflection', tier: 1, column: 2, rank: 2, maxRank: 5 },
  { tab: 2, tabName: 'Fury', name: 'Cruelty', tier: 1, column: 3, rank: 5, maxRank: 5 },
  { tab: 3, tabName: 'Protection', name: 'Shield Specialization', tier: 1, column: 2, rank: 5, maxRank: 5 },
]
const AURAS: AuraInfo[] = [
  { id: 9885, name: 'Mark of the Wild' },
  { id: 20217, name: 'Blessing of Kings' },
  { id: 10938, name: 'Power Word: Fortitude' },
  { id: 460939, name: 'Might of Stormwind' },
]

const SHEET: Record<string, string> = { health: 'healthMax' }

describe('talents and buffs from the export', () => {
  it('reproduce every number on the in-game sheet with nothing entered by hand', () => {
    const snapshot = { ...load(), talents: TALENTS, auras: AURAS }
    const lines = statLines(equippedSet(snapshot), snapshot)
    const compared: Record<string, [number, number]> = {}
    for (const stat of ['strength', 'agility', 'stamina', 'intellect', 'spirit', 'health', 'armor', 'attackPower', 'crit', 'dodge', 'parry', 'block', 'blockValue']) {
      const game = snapshot.sheet[SHEET[stat] ?? stat]
      const line = lines.find((l) => l.stat === stat)
      expect(typeof game, stat).toBe('number')
      expect(line, stat).toBeDefined()
      compared[stat] = [line!.value, Math.round((game as number) * 100) / 100]
    }
    for (const [stat, [ours, game]] of Object.entries(compared)) {
      expect(Math.abs(ours - game), `${stat}: app ${ours}, game ${game}`).toBeLessThanOrEqual(0.011)
    }
  })

  it('leave the totals at base plus items when switched off', () => {
    const snapshot = { ...load(), talents: TALENTS, auras: AURAS }
    const bare = statLines(equippedSet(snapshot), load())
    const off = statLines(equippedSet(snapshot), snapshot, { talents: false, buffs: false })
    expect(off).toEqual(bare)
  })

  it('lets one buff be left out', () => {
    const snapshot = { ...load(), talents: TALENTS, auras: AURAS }
    const value = (options: Parameters<typeof statLines>[2], stat: string) =>
      statLines(equippedSet(snapshot), snapshot, options).find((l) => l.stat === stat)!.value
    expect(value({}, 'health') - value({ disabledAuras: [460939] }, 'health')).toBe(300)
    expect(value({}, 'armor') - value({ disabledAuras: [9885] }, 'armor')).toBeGreaterThan(385)
  })

  it('reads amounts from the game data', () => {
    const resolved = resolveTalents('WARRIOR', TALENTS, { shield: true })
    expect(resolved.map((t) => [t.tree, t.name, t.rank, t.effects])).toEqual([
      ['Arms', 'Deflection', 2, ['+2% parry']],
      ['Fury', 'Cruelty', 5, ['+5% crit']],
      ['Protection', 'Shield Specialization', 5, ['+5% block']],
    ])
    // Cruelty is a weapon crit talent: without a weapon it adds nothing.
    expect(resolved[1].inactive).toBe('needs a weapon')
    expect(talentModifiers(resolved).flat).toEqual({ parry: 2, block: 5 })
    const auras = resolveAuras(AURAS)
    expect(auras.map((a) => a.source)).toEqual(['game', 'game', 'game', 'observed'])
    expect(auraModifiers(auras)).toEqual({
      attributeFlat: { strength: 16, agility: 16, stamina: 86, intellect: 16, spirit: 16 },
      attributeMultiplier: { strength: 1.1, agility: 1.1, stamina: 1.1, intellect: 1.1, spirit: 1.1 },
      flat: { armor: 385, health: 300 },
    })
    expect(talentSummary('WARRIOR', TALENTS)).toBe('2 / 5 / 5')
  })

  it('finds a talent by its place in the tree when the name is translated', () => {
    const german: TalentPoint[] = [{ tab: 3, name: 'Vorahnung', tier: 2, column: 1, rank: 5 }]
    const [t] = resolveTalents('WARRIOR', german, { shield: true })
    expect([t.name, t.effects]).toEqual(['Anticipation', ['+20 Defense']])
  })

  it('lists a buff with no known sheet effect without changing anything', () => {
    const auras = resolveAuras([{ id: 1, name: 'Mystery' }])
    expect(auras[0]).toMatchObject({ name: 'Mystery', source: 'none', effects: [] })
    expect(auraModifiers(auras).flat).toEqual({})
  })
})

describe('live export from addon 0.1.4 with the talents WowSims Exporter read on the same character', () => {
  // Buffs are in the export itself (read by C_UnitAuras on build 71346).
  // Talents failed to export in 0.1.4, so they come from the talent string
  // the WowSims Exporter addon produced for the same character that day.
  const live = parseImport(readFileSync(new URL('./fixtures/nightelf-warrior-60-v0.1.4.txt', import.meta.url), 'utf8'))[0]
  const talents = talentsFromString('WARRIOR', '02-0505010501-250033120301021351')

  it('decodes the talent string to the 2 / 17 / 32 build on the talent screenshot', () => {
    expect(talentSummary('WARRIOR', talents)).toBe('2 / 17 / 32')
    const counted = resolveTalents('WARRIOR', talents, { shield: true }).filter((t) => t.effects.length > 0)
    expect(counted.map((t) => [t.name, t.rank])).toEqual([['Deflection', 2], ['Cruelty', 5], ['Shield Specialization', 5]])
  })

  it('carries the buffs the game reported', () => {
    expect(live.auras?.map((a) => a.id)).toEqual([2580, 20217, 460939, 10938, 9885])
  })

  it('matches every number on the in-game sheet', () => {
    const snapshot = { ...live, talents }
    const checks = validateSnapshot(snapshot, exportedModifiers(snapshot))
    expect(checks.length).toBeGreaterThanOrEqual(26)
    expect(checks.filter((c) => c.status !== 'match')).toEqual([])
  })

  it('with buffs alone, is off by exactly the three talents', () => {
    const off = validateSnapshot(live, exportedModifiers(live)).filter((c) => c.status !== 'match')
    expect(off.map((c) => [c.stat, c.residual])).toEqual([['crit', 5], ['parry', 2], ['block', 5]])
  })
})

describe('addon export of talents and buffs', () => {
  const [snapshot] = parseImport(runAddon(`
    SlashCmdList.FOREVERGEAREXPORT()
    return ForeverGearExportDB.chars["Tester@Normal"].export
  `))

  it('carries talents with their place in the tree', () => {
    expect(snapshot.addonVersion).toBe('0.1.7')
    expect(snapshot.talents).toHaveLength(6)
    expect(snapshot.talents).toContainEqual({ tab: 2, tabName: 'Fury', index: 2, name: 'Cruelty', tier: 1, column: 3, rank: 5, maxRank: 5 })
    expect(talentSummary('WARRIOR', snapshot.talents)).toBe('2 / 5 / 10')
  })

  it('carries buffs by spell id', () => {
    expect(snapshot.auras).toEqual([
      { id: 9885, name: 'Mark of the Wild', points: [385, 16] },
      { id: 20217, name: 'Blessing of Kings' },
    ])
  })

  it('applies them to the totals', () => {
    const lines = statLines(equippedSet(snapshot), snapshot)
    const bare = statLines(equippedSet(snapshot), snapshot, { talents: false, buffs: false })
    const diff = (stat: string) =>
      Math.round((lines.find((l) => l.stat === stat)!.value - bare.find((l) => l.stat === stat)!.value) * 100) / 100
    expect(diff('parry')).toBe(2 + 20 * 0.04) // Deflection 2, and Anticipation's 20 Defense
    expect(diff('defense')).toBe(20)
    expect(diff('crit')).toBeGreaterThan(5) // Cruelty 5 plus crit from buffed Agility
  })

  it('reads talents the way WoW Forever offers them, where the old talent calls do not exist', () => {
    // Live build 71346: GetNumTalentTabs, GetNumTalents, GetTalentInfo and
    // GetTalentTabInfo are absent; C_SpecializationInfo.GetTalentInfo exists.
    const [forever] = parseImport(runAddon(`
      GetNumTalentTabs, GetNumTalents, GetTalentInfo, GetTalentTabInfo = nil, nil, nil, nil
      SlashCmdList.FOREVERGEAREXPORT()
      return ForeverGearExportDB.chars["Tester@Normal"].export
    `))
    expect(forever.meta?.api?.GetTalentInfo).toBe(false)
    expect(forever.talents).toHaveLength(6)
    expect(forever.talents).toContainEqual(expect.objectContaining({ tab: 3, tabName: 'Protection', name: 'Anticipation', tier: 2, column: 1, rank: 5, spellId: 12320 }))
    expect(talentSummary('WARRIOR', forever.talents)).toBe('2 / 5 / 10')
    expect(statLines(equippedSet(forever), forever)).toEqual(statLines(equippedSet(forever), { ...forever, talents: snapshot.talents }))
  })

  it('reads talents from the trait system first, by definition id (the WowSims Exporter route)', () => {
    const [traits] = parseImport(runAddon(`
      MOCK_TRAITS = true
      GetNumTalentTabs, GetNumTalents, GetTalentInfo, GetTalentTabInfo = nil, nil, nil, nil
      SlashCmdList.FOREVERGEAREXPORT()
      return ForeverGearExportDB.chars["Tester@Normal"].export
    `))
    // Nodes with no points are left out.
    expect(traits.talents?.map((t) => [t.def, t.rank])).toEqual([[135488, 2], [135470, 5], [135507, 5]])
    const resolved = resolveTalents('WARRIOR', traits.talents, { shield: true })
    expect(resolved.map((t) => [t.tree, t.name, t.rank, t.max])).toEqual([
      ['Arms', 'Deflection', 2, 5],
      ['Fury', 'Cruelty', 5, 5],
      ['Protection', 'Shield Specialization', 5, 5],
    ])
    expect(talentSummary('WARRIOR', traits.talents)).toBe('2 / 5 / 5')
  })
})
