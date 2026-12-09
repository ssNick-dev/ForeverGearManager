import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  assign, candidates, checkBaselines, equippedSet, fromSaved, gearTotals, itemsByUid, statLines, toSaved,
} from '../engine/sets'
import { parseImport } from '../lib/importer'
import { sampleExport } from '../lib/sample'

function sample(sheet: Record<string, number> = {}) {
  const [snapshot] = parseImport(sampleExport(1_800_000_000))
  snapshot.sheet = sheet
  return snapshot
}
const find = (snapshot: ReturnType<typeof sample>, name: string) => snapshot.items.find((i) => i.name === name)!

describe('sets', () => {
  it('reads the equipped set from the export', () => {
    const snapshot = sample()
    const set = equippedSet(snapshot)
    const byUid = itemsByUid(snapshot.items)
    expect(byUid.get(set.head!)!.name).toBe('Helm of Valor')
    expect(byUid.get(set.back!)!.name).toBe('Stoneskin Gargoyle Cape')
    expect(byUid.get(set.offHand!)!.name).toBe('Draconian Deflector')
    expect(Object.keys(set)).toHaveLength(17)
  })

  it('sums gear stats but not weapon damage', () => {
    const snapshot = sample()
    const totals = gearTotals(equippedSet(snapshot), itemsByUid(snapshot.items))
    expect(totals.defense).toBe(7 + 5 + 7 + 10)
    expect(totals.hit).toBe(20)
    expect(totals.stamina).toBe(23 + 11 + 20 + 14 + 24 + 14 + 8 + 8 + 15 + 20 + 6 + 7 + 10 + 12 + 7)
    expect(totals.dps).toBeUndefined()
  })

  it('offers only items that fit the slot', () => {
    const snapshot = sample()
    expect(candidates('head', snapshot.items).map((i) => i.name).sort()).toEqual(
      ['Eye of Rend', "Gyth's Skull", 'Helm of Valor', 'Lionheart Helm'],
    )
    expect(candidates('offHand', snapshot.items).map((i) => i.name)).toContain('Deathbringer')
    expect(candidates('mainHand', snapshot.items).map((i) => i.name)).not.toContain('Draconian Deflector')
  })

  it('moves a ring instead of wearing it twice', () => {
    const snapshot = sample()
    const set = equippedSet(snapshot)
    const ring = find(snapshot, 'Blackstone Ring')
    expect(set.finger1).toBe(ring.uid)
    const next = assign(set, 'finger2', ring)
    expect(next.finger2).toBe(ring.uid)
    expect(next.finger1).toBeUndefined()
  })

  it('drops the off hand when a two-hander goes in', () => {
    const snapshot = sample()
    const twoHander = { ...find(snapshot, 'Deathbringer'), uid: 'x', slot: 'Two-Hand' }
    const next = assign(equippedSet(snapshot), 'mainHand', twoHander)
    expect(next.offHand).toBeUndefined()
  })

  const line = (lines: ReturnType<typeof statLines>, stat: string) => lines.find((l) => l.stat === stat)!

  it('builds level 60 totals from class and race base stats plus items', () => {
    const snapshot = sample()
    const lines = statLines(equippedSet(snapshot), snapshot)
    // Dwarf Warrior: Stamina 110 + 3, Strength 120 + 2, Agility 80 - 4.
    expect(line(lines, 'stamina')).toMatchObject({ value: 312, gear: 199, basis: 'table' })
    expect(line(lines, 'strength').value).toBe(228)
    expect(line(lines, 'agility').value).toBe(130)
    // 1689 base, 20 from the first 20 Stamina, 15 each for the other 292.
    expect(line(lines, 'health').value).toBe(6089)
    expect(line(lines, 'armor').value).toBe(6035 + 260)
    expect(line(lines, 'attackPower').value).toBe(160 + 456 + 36)
    expect(line(lines, 'defense').value).toBe(329)
    expect(line(lines, 'hit')).toMatchObject({ value: 2, unit: '%', gear: 20 })
    expect(line(lines, 'crit')).toMatchObject({ value: 7.5, unit: '%' })
    expect(line(lines, 'dodge').value).toBe(9.66)
    expect(line(lines, 'parry').value).toBe(6.16)
    expect(line(lines, 'block').value).toBe(6.16)
    // 40 on the shield plus 228 Strength at 1 per 20 less 1, rounded down.
    expect(line(lines, 'blockValue').value).toBe(50)
  })

  it('shows the change against the equipped set, including derived stats', () => {
    const snapshot = sample()
    const set = assign(equippedSet(snapshot), 'head', find(snapshot, "Gyth's Skull"))
    const lines = statLines(set, snapshot)
    // Helm of Valor (23 Sta, 9 Agi, no Def) out, Gyth's Skull (20 Sta, 6 Def) in.
    expect(line(lines, 'stamina').delta).toBe(-3)
    expect(line(lines, 'health').delta).toBe(-45)
    expect(line(lines, 'defense')).toMatchObject({ value: 335, delta: 6 })
    expect(line(lines, 'crit').delta).toBe(-0.45)
  })

  it('drops block when the shield comes off', () => {
    const snapshot = sample()
    const set = assign(equippedSet(snapshot), 'offHand', null)
    const lines = statLines(set, snapshot)
    expect(line(lines, 'block')).toMatchObject({ value: 0, delta: -6.16 })
  })

  it('keeps what the game sheet shows beyond base and items', () => {
    // 20 more Defense than base plus items explains, as a talent would give.
    const snapshot = sample({ defense: 349, stamina: 322 })
    const set = assign(equippedSet(snapshot), 'head', find(snapshot, "Gyth's Skull"))
    const lines = statLines(set, snapshot, { includeSheetExtras: true })
    expect(line(statLines(set, snapshot), 'defense').value).toBe(335)
    expect(line(lines, 'defense')).toMatchObject({ value: 355, other: 20, basis: 'table' })
    expect(line(lines, 'stamina')).toMatchObject({ value: 319, other: 10 })
    // The extra Defense also feeds avoidance: (355 - 300) * 0.04.
    expect(line(lines, 'parry').value).toBe(7.2)
  })

  it('below level 60 uses the character sheet for per-level bases and exact rating maths', () => {
    const snapshot = sample({ stamina: 60, agility: 40, healthMax: 800, armor: 900, dodge: 5, crit: 4 })
    snapshot.character.level = 17
    const set = assign(equippedSet(snapshot), 'head', find(snapshot, "Gyth's Skull"))
    const lines = statLines(set, snapshot)
    expect(line(lines, 'stamina')).toMatchObject({ value: 57, basis: 'sheet', delta: -3 })
    expect(line(lines, 'health')).toMatchObject({ value: 755, basis: 'sheet' })
    // Armor: +21 on the item, -9 Agility at 2 armor each.
    expect(line(lines, 'armor')).toMatchObject({ value: 903, basis: 'sheet' })
    expect(line(lines, 'defense')).toMatchObject({ value: 85 + 35, basis: 'rule', delta: 6 })
    expect(line(lines, 'hit')).toMatchObject({ value: 2, unit: '%', basis: 'rule' })
    // Parry: 5 base plus 35 Defense above base at 0.04 each.
    expect(line(lines, 'parry')).toMatchObject({ value: 6.4, unit: '%' })
    // Dodge: the sheet's 5% plus 6 more Defense.
    expect(line(lines, 'dodge')).toMatchObject({ value: 5.24, basis: 'sheet', unit: '%' })
    expect(line(lines, 'crit')).toMatchObject({ value: 4, basis: 'sheet' })
  })

  it('below level 60 without a sheet shows attributes as items only', () => {
    const snapshot = sample()
    snapshot.character.level = 17
    const lines = statLines(equippedSet(snapshot), snapshot)
    expect(line(lines, 'stamina')).toMatchObject({ value: 199, basis: 'gear' })
    expect(line(lines, 'dodge')).toMatchObject({ value: 2, unit: '%', basis: 'gear' })
    expect(lines.find((l) => l.stat === 'health')).toBeUndefined()
  })

  it('works out unbuffed, talentless level 60 totals for a real export, enchants included', () => {
    // Night Elf Warrior exported from the live game on build 71346. Every
    // value below is reconciled with the in-game sheet in validate.test.ts.
    // sixtyupgrades.com shows 257 / 108 / 283 for the first three because its
    // import drops enchants (All Stats +3, Agility +3, 25 Stamina, 120 Armor).
    const [snapshot] = parseImport(readFileSync(new URL('./fixtures/nightelf-warrior-60.txt', import.meta.url), 'utf8'))
    const lines = statLines(equippedSet(snapshot), snapshot)
    const value = (stat: string) => line(lines, stat).value
    expect(value('strength')).toBe(260)
    expect(value('agility')).toBe(114)
    expect(value('stamina')).toBe(308)
    expect(value('intellect')).toBe(33)
    expect(value('spirit')).toBe(55)
    expect(value('health')).toBe(1689 + 20 + 288 * 15)
    expect(value('attackPower')).toBe(160 + 520 + 100)
    expect(value('armor')).toBe(5981 + 228)
    expect(value('defense')).toBe(314)
    expect(value('hit')).toBe(7.5)
    expect(value('crit')).toBe(8.7)
    expect(value('block')).toBe(6.76)
    expect(value('dodge')).toBe(7.26)
    expect(value('blockValue')).toBe(50)
    // Base attributes agree with what the game itself reports with gear off.
    const base = snapshot.sheet.base as Record<string, number>
    expect(base).toEqual({ strength: 117, agility: 85, stamina: 109, intellect: 30, spirit: 45 })
    // With the sheet's extras, totals reproduce the in-game sheet (which had buffs up).
    const withExtras = statLines(equippedSet(snapshot), snapshot, { includeSheetExtras: true })
    expect(line(withExtras, 'health').value).toBe(8204)
    expect(line(withExtras, 'block').value).toBe(11.76)
    expect(line(withExtras, 'blockValue').value).toBe(52)
  })

  it('reads a shield block value the game stats call leaves out', () => {
    const [snapshot] = parseImport(readFileSync(new URL('./fixtures/nightelf-warrior-60.txt', import.meta.url), 'utf8'))
    const shield = snapshot.items.find((i) => i.name === 'Crest of Retribution')!
    expect(shield.stats).toMatchObject({ blockValue: 38, block: 6, armor: 2057 })
  })

  it('falls back when the race is not recognised', () => {
    const snapshot = sample()
    snapshot.character.race = 'Mystery'
    snapshot.character.raceName = 'Mystery'
    expect(line(statLines(equippedSet(snapshot), snapshot), 'stamina').basis).toBe('gear')
    expect(line(statLines(equippedSet(snapshot), snapshot), 'hit')).toMatchObject({ value: 2, unit: '%' })
  })

  it('checks baselines against totals, in percent where the stat is a percent', () => {
    const snapshot = sample()
    const lines = statLines(equippedSet(snapshot), snapshot)
    const results = checkBaselines({ defense: 440, hit: 2, health: 6000 }, lines)
    expect(results[0]).toMatchObject({ value: 329, met: false, margin: -111 })
    expect(results[1]).toMatchObject({ value: 2, unit: '%', met: true, margin: 0 })
    expect(results[2]).toMatchObject({ value: 6089, met: true })
  })

  it('restores a saved set after a re-import moved items around', () => {
    const snapshot = sample()
    const saved = toSaved(equippedSet(snapshot), itemsByUid(snapshot.items))
    const moved = snapshot.items
      .filter((i) => i.name !== 'Force of Will')
      .map((i, n) => ({ ...i, uid: `bags:9:${n}`, location: 'bags' as const }))
    const { set, missing } = fromSaved(saved, moved)
    expect(missing).toEqual(['Trinket 1'])
    expect(Object.keys(set)).toHaveLength(16)
    expect(new Set(Object.values(set)).size).toBe(16)
  })
})
