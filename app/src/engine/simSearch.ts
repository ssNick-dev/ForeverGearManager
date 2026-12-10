// Lets the simulation correct the stat-weight search. Stat weights only see
// an item's stats: a chance-on-hit effect, an on-use effect, a set bonus or a
// weapon's speed does not show up in them, so the search can prefer a weapon
// that does less in an actual fight. This picks the swaps worth trying in
// the simulator and combines the ones that prove better.

import type { ItemInstance, Snapshot } from '../lib/types'
import { breaksUnique, scoreSet } from './optimizer'
import { candidates, itemsByUid, SET_SLOTS, type GearSet, type StatGoal } from './sets'
import { margin, RANKINGS, rankValue, type RankBy, type SimDb, type SimOutcome } from './simRequest'

export interface Trial {
  slotId: string
  item: ItemInstance
  /** The base set with this one item swapped in. */
  set: GearSet
}

/** Weapon slots are always tried: speed and damage range matter beyond what a weight per point of damage says. */
const ALWAYS = new Set(['mainHand', 'offHand'])

/** True when the item does something the stat weights cannot see. */
export function hasHiddenEffect(item: ItemInstance, db: SimDb): boolean {
  const row = db.items[String(item.itemId)] as { itemEffects?: unknown[]; setName?: string } | undefined
  return !!row && ((row.itemEffects?.length ?? 0) > 0 || !!row.setName)
}

function swap(base: GearSet, slotId: string, item: ItemInstance, byUid: Map<string, ItemInstance>): GearSet | undefined {
  // Worn elsewhere in the set already (the other ring or trinket slot): not a new set.
  if (Object.values(base).includes(item.uid)) return undefined
  const set: GearSet = { ...base, [slotId]: item.uid }
  if (slotId === 'mainHand' && item.slot === 'Two-Hand') delete set.offHand
  const mainHand = set.mainHand ? byUid.get(set.mainHand) : undefined
  if (slotId === 'offHand' && mainHand?.slot === 'Two-Hand') return undefined
  return breaksUnique(set, byUid) ? undefined : set
}

/**
 * One-item swaps of the base set that are worth a simulated fight: owned items
 * with an effect the weights cannot see, every owned weapon and shield, and
 * whatever is equipped now. A swap that would miss a minimum the base set
 * meets is left out. At most `limit`, highest item level first.
 */
export function trialSwaps(
  snapshot: Snapshot,
  base: GearSet,
  equipped: GearSet,
  db: SimDb,
  goals: StatGoal[],
  unusable: (item: ItemInstance, slotId: string) => string | undefined,
  limit: number,
): { trials: Trial[]; skipped: number } {
  const byUid = itemsByUid(snapshot.items)
  const allowed = scoreSet(base, snapshot, goals, undefined, byUid).shortfall + 1e-9
  const all: Trial[] = []
  const seen = new Set<string>()
  for (const slot of SET_SLOTS) {
    for (const item of candidates(slot.id, snapshot.items)) {
      if (base[slot.id] === item.uid || unusable(item, slot.id)) continue
      if (!ALWAYS.has(slot.id) && item.uid !== equipped[slot.id] && !hasHiddenEffect(item, db)) continue
      const set = swap(base, slot.id, item, byUid)
      if (!set) continue
      // The same item in the other ring or trinket slot is the same trial.
      const key = `${slot.id.replace(/\d$/, '')}:${item.uid}`
      if (seen.has(key)) continue
      seen.add(key)
      if (scoreSet(set, snapshot, goals, undefined, byUid).shortfall > allowed) continue
      all.push({ slotId: slot.id, item, set })
    }
  }
  all.sort((a, b) => (b.item.ilvl ?? 0) - (a.item.ilvl ?? 0))
  return { trials: all.slice(0, limit), skipped: Math.max(0, all.length - limit) }
}

export interface Proven {
  trial: Trial
  /** How much better than the base set, in the ranked number's own unit; always positive. */
  gain: number
}

/**
 * The trials that beat the base set by more than chance explains: the gap
 * must exceed the 95% margins of both averages put together.
 */
export function provenSwaps(base: SimOutcome, trials: Trial[], outcomes: SimOutcome[], by: RankBy): Proven[] {
  const lower = RANKINGS.find((r) => r.id === by)!.lowerIsBetter
  const noise = (o: SimOutcome) => {
    if (by !== 'deathChance') return margin(o[by], o.iterations)
    const p = o.deathChance / 100
    return o.iterations > 0 ? 196 * Math.sqrt((p * (1 - p)) / o.iterations) : 0
  }
  const proven: Proven[] = []
  trials.forEach((trial, index) => {
    const outcome = outcomes[index]
    const gain = (rankValue(outcome, by) - rankValue(base, by)) * (lower ? -1 : 1)
    if (gain > Math.hypot(noise(base), noise(outcome))) proven.push({ trial, gain })
  })
  return proven.sort((a, b) => b.gain - a.gain)
}

/**
 * Puts the proven swaps together, biggest gain first. A swap is skipped when
 * its slot is taken by a better one or the set would no longer be wearable.
 */
export function combineSwaps(snapshot: Snapshot, base: GearSet, proven: Proven[], goals: StatGoal[]): { set: GearSet; used: Proven[] } {
  const byUid = itemsByUid(snapshot.items)
  const allowed = scoreSet(base, snapshot, goals, undefined, byUid).shortfall + 1e-9
  let set = base
  const used: Proven[] = []
  const taken = new Set<string>()
  for (const entry of proven) {
    const { slotId, item } = entry.trial
    if (taken.has(slotId)) continue
    const next = swap(set, slotId, item, byUid)
    if (!next || scoreSet(next, snapshot, goals, undefined, byUid).shortfall > allowed) continue
    set = next
    taken.add(slotId)
    // A two-hander empties the off hand: nothing else may claim it.
    if (slotId === 'mainHand' && item.slot === 'Two-Hand') taken.add('offHand')
    used.push(entry)
  }
  return { set, used }
}
