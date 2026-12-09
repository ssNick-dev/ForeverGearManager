import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { crossCheck, summarizeDb } from '../engine/dbcheck'
import { parseImport } from '../lib/importer'
import type { ItemDb } from '../lib/itemdb'
import { enchantFromDb, enchantIdOf, enchantStats, fromEnchant } from '../lib/stats'

const db = JSON.parse(readFileSync(new URL('../../public/itemdb.json', import.meta.url), 'utf8')) as ItemDb
const live = parseImport(readFileSync(new URL('./fixtures/nightelf-warrior-60-v0.1.4.txt', import.meta.url), 'utf8'))[0]

describe('enchants by id', () => {
  it('reads the effect id from plain and coloured links', () => {
    expect(enchantIdOf('item:226872:928:::::::60:1491::11:::::::')).toBe(928)
    expect(enchantIdOf('|cnIQ4:|Hitem:226872:928::::::::60|h[Chestguard]|h|r')).toBe(928)
    expect(enchantIdOf('item:226865::::::::60:1491')).toBeUndefined()
    expect(enchantIdOf(undefined)).toBeUndefined()
  })

  it('agrees with the tooltip line on every enchant the live character has', () => {
    const enchanted = live.items.filter((i) => enchantIdOf(i.link) !== undefined)
    expect(enchanted.length).toBeGreaterThanOrEqual(8)
    for (const item of enchanted) {
      const known = enchantFromDb(enchantIdOf(item.link))
      expect(known, `${item.name} enchant ${enchantIdOf(item.link)}`).toBeDefined()
      const fromTip = fromEnchant(item.tip)
      // Proc enchants (Crusader, shield spike) have no stats in either source.
      // The database also lists ranged attack power, which the tooltip folds into "Attack Power".
      const { rangedAttackPower: _ranged, ...stats } = known!.stats
      expect(stats, item.name).toEqual(fromTip)
    }
  })

  it('prefers the database and falls back to the tooltip', () => {
    expect(enchantStats('item:1:929::', ['Enchanted: something unreadable'])).toEqual({ stamina: 7 })
    expect(enchantStats('item:1:99999999::', ['Enchanted: Stamina +7'])).toEqual({ stamina: 7 })
    expect(enchantStats('item:1:::', undefined)).toEqual({})
  })
})

describe('tooltip reading', () => {
  it('does not count attack power that only applies against one creature type', () => {
    const seal = live.items.find((i) => i.name === 'Seal of the Dawn')!
    expect(seal.stats.attackPower).toBeUndefined()
  })
})

describe('gear against the item database', () => {
  const checks = crossCheck(live, db.items)

  it('agrees with the live game on everything but one known weapon', () => {
    const counts = summarizeDb(checks)
    // Real disagreement, observed 2026-12-09 on build 71346: the client shows Iceblade Hacker
    // as 16 - 66 damage (20.4 per second), the database has 16 - 65 (20.25).
    expect(checks.filter((c) => c.status === 'differs').map((c) => [c.item.name, c.diffs])).toEqual([
      ['Iceblade Hacker', [{ stat: 'dps', game: 20.4, database: 20.25 }]],
    ])
    expect(counts.match).toBeGreaterThan(30)
    expect(counts.enchantDiffs).toBe(0)
    expect(counts.enchantsUnknown).toBe(0)
  })

  it('reports an item the game and the database state differently', () => {
    const tampered = { ...live, items: live.items.map((i, n) => (n === 0 ? { ...i, stats: { ...i.stats, stamina: (i.stats.stamina ?? 0) + 5 } } : i)) }
    const target = tampered.items[0]
    const row = crossCheck(tampered, db.items).find((c) => c.item.uid === target.uid)!
    expect(row.status).toBe('differs')
    expect(row.diffs).toEqual([{ stat: 'stamina', game: target.stats.stamina, database: target.stats.stamina - 5 }])
  })

  it('says so when the database does not have an item', () => {
    const odd = { ...live, items: [{ ...live.items.find((i) => i.slot !== null)!, itemId: 999999999, link: 'item:999999999' }] }
    expect(crossCheck(odd, db.items)[0].status).toBe('missing')
  })
})
