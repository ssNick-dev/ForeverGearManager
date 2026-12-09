import { describe, expect, it } from 'vitest'
import {
  assign, candidates, checkBaselines, equippedSet, estimatedHealth, fromSaved, gearTotals, itemsByUid, statLines, toSaved,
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

  it('estimates totals from the sheet plus the change in gear', () => {
    const snapshot = sample({ stamina: 300, defense: 329, healthMax: 5000 })
    const set = assign(equippedSet(snapshot), 'head', find(snapshot, "Gyth's Skull"))
    const lines = statLines(set, snapshot)
    // Helm of Valor (23 Sta, no Def) out, Gyth's Skull (20 Sta, 6 Def) in.
    expect(lines.find((l) => l.stat === 'stamina')).toMatchObject({ delta: -3, total: 297 })
    expect(lines.find((l) => l.stat === 'defense')).toMatchObject({ delta: 6, total: 335 })
    expect(lines.find((l) => l.stat === 'stamina')!.basis).toBe('sheet')
    const dodge = lines.find((l) => l.stat === 'dodge')!
    expect(dodge.basis).toBe('gear')
    expect(dodge.total).toBeUndefined()
    expect(estimatedHealth(set, snapshot)).toBe(5000 - 3 * 15)
  })

  it('works out Defense and hit from level and items when the sheet lacks them', () => {
    const snapshot = sample()
    const lines = statLines(equippedSet(snapshot), snapshot)
    // Level 60: base 300, plus 29 Defense on the equipped gear.
    expect(lines.find((l) => l.stat === 'defense')).toMatchObject({ basis: 'rule', total: 329, gear: 29 })
    expect(lines.find((l) => l.stat === 'hit')).toMatchObject({ basis: 'rule', total: 2 })
  })

  it('shows base Defense even with no Defense on any item', () => {
    const snapshot = sample()
    snapshot.items = snapshot.items.map((i) => ({ ...i, stats: { stamina: 1 } }))
    snapshot.character.level = 17
    const defense = statLines(equippedSet(snapshot), snapshot).find((l) => l.stat === 'defense')
    expect(defense).toMatchObject({ basis: 'rule', total: 85, gear: 0 })
  })

  it('prefers the game sheet over the level rule', () => {
    const snapshot = sample({ defense: 349 })
    const defense = statLines(equippedSet(snapshot), snapshot).find((l) => l.stat === 'defense')
    expect(defense).toMatchObject({ basis: 'sheet', total: 349 })
  })

  it('checks baselines against the best total available', () => {
    const snapshot = sample()
    const lines = statLines(equippedSet(snapshot), snapshot)
    const results = checkBaselines({ defense: 440, hit: 2, dodge: 5 }, lines)
    expect(results[0]).toMatchObject({ basis: 'rule', value: 329, met: false, margin: -111 })
    expect(results[1]).toMatchObject({ basis: 'rule', value: 2, met: true, margin: 0 })
    expect(results[2]).toMatchObject({ basis: 'gear', value: 2, met: false })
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
