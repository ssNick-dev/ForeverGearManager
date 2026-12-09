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
    expect(line(lines, 'blockValue').value).toBe(51.4)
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
    const lines = statLines(set, snapshot)
    expect(line(lines, 'defense')).toMatchObject({ value: 355, other: 20, basis: 'table' })
    expect(line(lines, 'stamina')).toMatchObject({ value: 319, other: 10 })
    // The extra Defense also feeds avoidance: (355 - 300) * 0.04.
    expect(line(lines, 'parry').value).toBe(7.2)
  })

  it('falls back to the character sheet below level 60, where no tables exist', () => {
    const snapshot = sample({ stamina: 60, healthMax: 800 })
    snapshot.character.level = 17
    const set = assign(equippedSet(snapshot), 'head', find(snapshot, "Gyth's Skull"))
    const lines = statLines(set, snapshot)
    expect(line(lines, 'stamina')).toMatchObject({ value: 57, basis: 'sheet', delta: -3 })
    expect(line(lines, 'health')).toMatchObject({ value: 755, basis: 'sheet' })
    expect(line(lines, 'defense')).toMatchObject({ value: 85 + 35, basis: 'rule' })
    expect(line(lines, 'hit')).toMatchObject({ value: 20, unit: '', basis: 'gear' })
  })

  it('falls back when the race is not recognised', () => {
    const snapshot = sample()
    snapshot.character.race = 'Mystery'
    snapshot.character.raceName = 'Mystery'
    expect(line(statLines(equippedSet(snapshot), snapshot), 'stamina').basis).toBe('gear')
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
