import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { findUpgrades, goalsFor, scoreStats, unusable, UPGRADE_SLOTS } from '../engine/upgrades'
import { equippedSet, itemsByUid } from '../engine/sets'
import { parseImport } from '../lib/importer'
import type { ItemDb } from '../lib/itemdb'

const db = JSON.parse(readFileSync(new URL('../../public/itemdb.json', import.meta.url), 'utf8')) as ItemDb
const snapshot = parseImport(readFileSync(new URL('./fixtures/nightelf-warrior-60-v0.1.3.txt', import.meta.url), 'utf8'))[0]
const survival = goalsFor('WARRIOR').find((g) => g.id === 'protection.pre-bis-balanced')!.weights

describe('item database', () => {
  it('holds every equippable item once, with a slot the app knows', () => {
    expect(db.items.length).toBeGreaterThan(7000)
    expect(new Set(db.items.map((i) => i.id)).size).toBe(db.items.length)
    const known = new Set(UPGRADE_SLOTS.flatMap((s) => s.accepts))
    expect(db.items.filter((i) => !known.has(i.s))).toEqual([])
  })

  it('agrees with the live game on every item the character wears', () => {
    const byId = new Map(db.items.map((i) => [i.id, i]))
    const worn = snapshot.items.filter((i) => i.location === 'equipped')
    const compared = ['strength', 'agility', 'stamina', 'intellect', 'spirit', 'armor', 'defense', 'hit', 'crit', 'dodge', 'parry', 'block', 'blockValue', 'attackPower']
    let checked = 0
    for (const item of worn) {
      const row = byId.get(item.itemId)
      if (!row) continue
      checked++
      const pick = (stats: Record<string, number>) => Object.fromEntries(compared.filter((s) => stats[s]).map((s) => [s, stats[s]]))
      expect({ name: row.n, stats: pick(row.st) }).toEqual({ name: item.name, stats: pick(item.stats) })
    }
    expect(checked).toBeGreaterThanOrEqual(15)
  })
})

describe('stat weights', () => {
  it('are the ones WoWSims Forever publishes, not ours', () => {
    // ui/specs/warrior/protection/presets.ts, PreBiSBalancedEpWeights.
    expect(survival).toEqual({
      stamina: 1.15, hp5: 0.07, strength: 0.63, agility: 0.58, attackPower: 0.27, hit: 0.04, crit: 0.43, haste: 0.26,
      expertise: 2.06, armorPenetration: 0.11, defense: 0.41, blockValue: 0.8, dodge: 0.11, parry: 0.13, armor: 0.07, dps: 1.38,
    })
    expect(goalsFor('WARRIOR').map((g) => g.id)).toEqual([
      'dps.pre-bis-fury', 'dps.pre-bis-arms', 'dps.pre-bis-fury-2h', 'protection.pre-bis-offensive', 'protection.pre-bis-balanced',
    ])
    expect(goalsFor('MAGE')).toEqual([])
  })

  it('weigh weapon damage by the hand it goes in', () => {
    const weights = { dps: 2, offHandDps: 1 }
    expect(scoreStats({ dps: 50 }, weights, 'mainHand')).toBe(100)
    expect(scoreStats({ dps: 50 }, weights, 'offHand')).toBe(50)
    expect(scoreStats({ dps: 50 }, weights, 'ranged')).toBe(0)
  })
})

describe('upgrade finder', () => {
  it('lists only items that beat nothing worse than what is worn, best first', () => {
    const result = findUpgrades(snapshot, db.items, 'head', survival)
    expect(result.replaces?.slot).toBe('Head')
    expect(result.list.length).toBeGreaterThan(5)
    const scores = result.list.map((u) => u.score)
    expect(scores).toEqual([...scores].sort((a, b) => b - a))
    expect(result.list[0].gain).toBe(Math.round((result.list[0].score - result.replacesScore) * 100) / 100)
    for (const u of result.list) expect(u.item.s).toBe('Head')
  })

  it('leaves out what the character owns or cannot use', () => {
    const owned = new Set(snapshot.items.map((i) => i.itemId))
    for (const slot of UPGRADE_SLOTS) {
      for (const u of findUpgrades(snapshot, db.items, slot.id, survival).list) {
        expect(owned.has(u.item.id), u.item.n).toBe(false)
        expect(unusable(u.item, snapshot, slot.id), u.item.n).toBeUndefined()
      }
    }
    const withOwned = findUpgrades(snapshot, db.items, 'waist', survival, { includeOwned: true, limit: 5000 })
    expect(withOwned.list.some((u) => u.owned)).toBe(true)
  })

  it('compares rings with the weaker of the two worn', () => {
    const byUid = itemsByUid(snapshot.items)
    const worn = equippedSet(snapshot)
    const scores = ['finger1', 'finger2'].map((s) => scoreStats(byUid.get(worn[s]!)!.stats, survival, 'finger'))
    expect(findUpgrades(snapshot, db.items, 'finger', survival).replacesScore).toBe(Math.min(...scores))
  })

  it('knows a Warrior cannot use wands or class-locked gear, and a Priest cannot wear plate', () => {
    const wand = db.items.find((i) => i.w === 'Wand')!
    expect(unusable(wand, snapshot, 'ranged')).toBe('cannot use Wand')
    const priestOnly = db.items.find((i) => i.c?.length === 1 && i.c[0] === 'PRIEST')!
    expect(unusable(priestOnly, snapshot, 'head')).toBe('other classes only')
    const plate = db.items.find((i) => i.a === 4 && i.s === 'Chest' && !i.c)!
    const priest = { ...snapshot, character: { ...snapshot.character, class: 'PRIEST' } }
    expect(unusable(plate, priest, 'chest')).toBe('armor type too heavy')
  })

  it('can be narrowed to a source', () => {
    const quests = findUpgrades(snapshot, db.items, 'chest', survival, { sources: new Set(['quest']) })
    expect(quests.list.length).toBeGreaterThan(0)
    for (const u of quests.list) expect(u.item.src?.some(([k]) => k === 'quest')).toBe(true)
  })
})
