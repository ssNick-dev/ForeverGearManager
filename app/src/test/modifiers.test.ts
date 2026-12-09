import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { auraModifiers, resolveAuras, resolveTalents, talentModifiers, talentSummary } from '../engine/modifiers'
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

describe('addon 0.1.4 export', () => {
  const [snapshot] = parseImport(runAddon(`
    SlashCmdList.FOREVERGEAREXPORT()
    return ForeverGearExportDB.chars["Tester@Normal"].export
  `))

  it('carries talents with their place in the tree', () => {
    expect(snapshot.addonVersion).toBe('0.1.4')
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
})
