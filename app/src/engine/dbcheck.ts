// Cross-check of imported gear against the item database. The game client
// and the database are independent sources for the same numbers: the client
// is current but its stat call has gaps, the database is complete but is a
// snapshot. Where they disagree, one of them is wrong or out of date, and
// the player is told which item instead of either being trusted blindly.

import type { DbItem } from '../lib/itemdb'
import { enchantFromDb, enchantIdOf, fromEnchant } from '../lib/stats'
import type { ItemInstance, Snapshot } from '../lib/types'

/** Stats both sources state for an item. */
const COMPARED = [
  'strength', 'agility', 'stamina', 'intellect', 'spirit', 'armor', 'defense', 'hit', 'crit', 'expertise',
  'dodge', 'parry', 'block', 'blockValue', 'attackPower', 'dps',
]

export type DbStatus = 'match' | 'differs' | 'missing' | 'suffix'

export interface StatDiff {
  stat: string
  game: number
  database: number
}

export interface ItemCheck {
  item: ItemInstance
  status: DbStatus
  diffs: StatDiff[]
  /** Set when the item is enchanted. */
  enchant?: {
    id: number
    /** Name in the database, absent when the database does not know the id. */
    name?: string
    /** Where the tooltip's enchant line and the database disagree. */
    diffs: StatDiff[]
  }
}

function diff(game: Record<string, number>, database: Record<string, number>, stats: Iterable<string>): StatDiff[] {
  const out: StatDiff[] = []
  for (const stat of stats) {
    const a = game[stat] ?? 0
    const b = database[stat] ?? 0
    // The game states damage per second to two places on some weapons and four on others.
    const tolerance = stat === 'dps' ? 0.006 : 0.001
    if (Math.abs(a - b) > tolerance) out.push({ stat, game: a, database: b })
  }
  return out
}

/** One row per distinct piece of gear in the snapshot. */
export function crossCheck(snapshot: Snapshot, items: DbItem[]): ItemCheck[] {
  const byId = new Map(items.map((i) => [i.id, i]))
  const seen = new Set<string>()
  const out: ItemCheck[] = []
  for (const item of snapshot.items) {
    if (item.slot === null) continue
    const key = item.link ?? String(item.itemId)
    if (seen.has(key)) continue
    seen.add(key)
    const row = byId.get(item.itemId)
    const check: ItemCheck = { item, status: 'match', diffs: [] }
    if (!row) check.status = 'missing'
    else if (row.sfx) check.status = 'suffix'
    else {
      check.diffs = diff(item.stats, row.st, COMPARED)
      if (check.diffs.length > 0) check.status = 'differs'
    }
    const enchantId = enchantIdOf(item.link)
    if (enchantId !== undefined) {
      const known = enchantFromDb(enchantId)
      const fromTip = fromEnchant(item.tip)
      const hasLine = (item.tip ?? []).some((line) => /^Enchanted:/i.test(line))
      // The database lists melee and ranged attack power apart; the tooltip says "Attack Power" for both.
      const dbStats = { ...(known?.stats ?? {}) }
      if (dbStats.rangedAttackPower === dbStats.attackPower) delete dbStats.rangedAttackPower
      check.enchant = {
        id: enchantId,
        name: known?.name,
        // Only where the tooltip line could be read: procs and unknown wording give nothing to compare.
        diffs: known && hasLine && Object.keys(fromTip).length > 0
          ? diff(fromTip, dbStats, new Set([...Object.keys(fromTip), ...Object.keys(dbStats)]))
          : [],
      }
    }
    out.push(check)
  }
  return out
}

export function summarizeDb(checks: ItemCheck[]): Record<DbStatus, number> & { enchants: number; enchantsUnknown: number; enchantDiffs: number } {
  const counts = { match: 0, differs: 0, missing: 0, suffix: 0, enchants: 0, enchantsUnknown: 0, enchantDiffs: 0 }
  for (const c of checks) {
    counts[c.status]++
    if (c.enchant) {
      counts.enchants++
      if (!c.enchant.name) counts.enchantsUnknown++
      if (c.enchant.diffs.length > 0) counts.enchantDiffs++
    }
  }
  return counts
}
