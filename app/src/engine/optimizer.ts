// Gear optimizer: the best set the character can make from gear it owns.
//
// What "best" means comes from the player, in this order:
//  1. Every minimum in the stat priorities is met, or missed by as little as
//     possible when no set can meet them all.
//  2. The chosen goal is as high as possible. A goal is a set of stat weights
//     (WoWSims Forever's published presets) summed over the gear. A stat
//     above its maximum earns nothing for the part above.
//  3. Ties go to the stat priorities in their order. With no goal chosen the
//     priorities alone decide.
//
// Sets are compared by their real totals (statLines), never by adding item
// stats up, so talents, buffs, percent bonuses and rounding all count.

import type { ItemInstance, Snapshot } from '../lib/types'
import { RATING_PER } from './baseStats'
import {
  candidates, checkGoals, enchantStatsOf, equippedSet, itemsByUid, SET_SLOTS, statLines,
  type GearSet, type GoalResult, type StatGoal, type StatLine,
} from './sets'
import { scoreStats, type Weights } from './upgrades'

export interface OptimizeOptions {
  /** Stat weights of the goal. Absent: the stat priorities alone decide. */
  weights?: Weights
  /** A goal worked out from the whole character sheet of a set; it replaces the weights' goal value. */
  measure?: (lines: StatLine[]) => number
  /** Says why an owned item cannot be worn in a slot; undefined when it can. */
  unusable?: (item: ItemInstance, slotId: string) => string | undefined
  /** How many of the best partial answers the search carries from slot to slot. */
  beam?: number
  /** The set to start from; the equipped set when absent. */
  start?: GearSet
}

export interface SetScore {
  set: GearSet
  lines: StatLine[]
  goals: GoalResult[]
  /** Sum of each missed minimum as a share of that minimum; 0 when all are met. */
  shortfall: number
  /** Goal value of the set: weighted gear stats, less what lies above a maximum. */
  score: number
  /** Each stat priority's value, cut at its maximum, in priority order. */
  priority: number[]
}

export interface OptimizeResult {
  best: SetScore
  current: SetScore
  /** Slots where the best set differs from the starting set. */
  changes: { slotId: string; from?: ItemInstance; to?: ItemInstance }[]
  /** Sets whose totals were worked out. */
  evaluated: number
  /** The best few sets the search ended with, best first; the first is `best`. */
  top: SetScore[]
}

/** How many of the best sets a search hands back for a closer look. */
export const TOP_SETS = 5

const EPSILON = 1e-9
const PAIRS: Record<string, string> = { finger1: 'finger2', finger2: 'finger1', trinket1: 'trinket2', trinket2: 'trinket1' }

/** What an item shares a wear limit with: its "Unique-Equipped" family, or itself when plain unique. */
function uniqueLimit(item: ItemInstance): { key: string; limit: number } | undefined {
  for (const line of item.tip ?? []) {
    const family = line.match(/^Unique-Equipped: (.+) \((\d+)\)$/)
    if (family) return { key: family[1], limit: Number(family[2]) }
    if (/^Unique/.test(line)) return { key: `item:${item.itemId}`, limit: 1 }
  }
  return undefined
}

export function breaksUnique(set: GearSet, byUid: Map<string, ItemInstance>): boolean {
  const counts = new Map<string, number>()
  for (const uid of Object.values(set)) {
    const item = uid ? byUid.get(uid) : undefined
    const unique = item && uniqueLimit(item)
    if (!unique) continue
    const count = (counts.get(unique.key) ?? 0) + 1
    if (count > unique.limit) return true
    counts.set(unique.key, count)
  }
  return false
}

function itemScore(item: ItemInstance, slotId: string, weights: Weights): number {
  return scoreStats(item.stats, weights, slotId) + scoreStats(enchantStatsOf(item), weights, slotId)
}

/** Scores one whole set. */
export function scoreSet(set: GearSet, snapshot: Snapshot, goals: StatGoal[], weights: Weights | undefined, byUid = itemsByUid(snapshot.items)): SetScore {
  const lines = statLines(set, snapshot, {})
  const results = checkGoals(goals, lines)
  let shortfall = 0
  let score = 0
  const priority: number[] = []
  const twoHand = set.mainHand ? byUid.get(set.mainHand)?.slot === 'Two-Hand' : false
  if (weights) {
    for (const [slotId, uid] of Object.entries(set)) {
      const item = uid ? byUid.get(uid) : undefined
      if (item && !(slotId === 'offHand' && twoHand)) score += itemScore(item, slotId, weights)
    }
  }
  for (const r of results) {
    if (!r.on) continue
    if (r.min !== undefined && r.min > 0 && r.short > 0) shortfall += r.short / r.min
    if (weights && r.over > 0) {
      // Weights are per point of rating; the sheet shows these stats in percent.
      const perUnit = r.unit === '%' ? (RATING_PER[r.stat as keyof typeof RATING_PER] ?? 1) : 1
      score -= (weights[r.stat] ?? 0) * r.over * perUnit
    }
    priority.push(r.max !== undefined ? Math.min(r.value, r.max) : r.value)
  }
  return { set, lines, goals: results, shortfall, score, priority }
}

/** Negative when a is the better set. */
export function compareSets(a: SetScore, b: SetScore, useScore: boolean): number {
  if (Math.abs(a.shortfall - b.shortfall) > EPSILON) return a.shortfall - b.shortfall
  if (useScore && Math.abs(a.score - b.score) > EPSILON) return b.score - a.score
  for (let i = 0; i < a.priority.length; i++) {
    const d = (b.priority[i] ?? 0) - a.priority[i]
    if (Math.abs(d) > EPSILON) return d
  }
  return 0
}

const keyOf = (set: GearSet) => SET_SLOTS.map((s) => set[s.id] ?? '').join('|')

/**
 * Searches the gear the character owns. The search fills one slot at a time
 * and carries the best few hundred whole sets forward (a beam search), twice
 * over all slots, so a change in one slot can be answered in another. It is
 * not an exhaustive search: with many items per slot that would be billions
 * of sets.
 */
export function optimize(snapshot: Snapshot, goals: StatGoal[], options: OptimizeOptions = {}): OptimizeResult {
  const byUid = itemsByUid(snapshot.items)
  const width = options.beam ?? 40
  const useScore = options.weights !== undefined || options.measure !== undefined
  const start = options.start ?? equippedSet(snapshot)
  let evaluated = 0
  const score = (set: GearSet) => {
    evaluated++
    const scored = scoreSet(set, snapshot, goals, options.weights, byUid)
    if (options.measure) scored.score = options.measure(scored.lines)
    return scored
  }
  const pools = new Map(
    SET_SLOTS.map((slot) => [slot.id, candidates(slot.id, snapshot.items).filter((item) => !options.unusable?.(item, slot.id))]),
  )
  const current = score(start)
  let beam: SetScore[] = [current]
  const seen = new Set([keyOf(start)])
  // Weapons first: talents and the off hand depend on the main hand.
  const order = [...SET_SLOTS].sort((a, b) => Number(b.id === 'mainHand') - Number(a.id === 'mainHand')).map((s) => s.id)

  for (let pass = 0; pass < 2; pass++) {
    for (const slotId of order) {
      const next = [...beam]
      for (const state of beam) {
        const mainHand = state.set.mainHand ? byUid.get(state.set.mainHand) : undefined
        if (slotId === 'offHand' && mainHand?.slot === 'Two-Hand') continue
        for (const item of pools.get(slotId) ?? []) {
          if (state.set[slotId] === item.uid) continue
          // An item already worn in the paired slot stays there; the other order is the same set.
          if (Object.values(state.set).includes(item.uid)) continue
          const set: GearSet = { ...state.set, [slotId]: item.uid }
          if (slotId === 'mainHand' && item.slot === 'Two-Hand') delete set.offHand
          const key = keyOf(set)
          if (seen.has(key)) continue
          seen.add(key)
          if (PAIRS[slotId]) {
            // Rings and trinkets: the same two items the other way round are one set.
            const mirrored = { ...set, [slotId]: set[PAIRS[slotId]], [PAIRS[slotId]]: set[slotId] }
            seen.add(keyOf(mirrored))
          }
          if (breaksUnique(set, byUid)) continue
          next.push(score(set))
        }
      }
      next.sort((a, b) => compareSets(a, b, useScore))
      beam = next.slice(0, width)
    }
  }

  const top = beam.slice(0, TOP_SETS)
  const best = top[0]
  // A ring or trinket that stays on keeps its slot, so only real swaps show as changes.
  for (const { set } of top) {
    for (const [a, b] of [['finger1', 'finger2'], ['trinket1', 'trinket2']]) {
      if ((set[a] !== undefined && set[a] === start[b]) || (set[b] !== undefined && set[b] === start[a])) {
        ;[set[a], set[b]] = [set[b], set[a]]
      }
    }
  }
  const changes = SET_SLOTS.filter((slot) => best.set[slot.id] !== start[slot.id]).map((slot) => ({
    slotId: slot.id,
    from: start[slot.id] ? byUid.get(start[slot.id]!) : undefined,
    to: best.set[slot.id] ? byUid.get(best.set[slot.id]!) : undefined,
  }))
  return { best, current, changes, evaluated, top }
}

/**
 * Effective health against physical hits: how much raw damage it takes to
 * empty the health bar once armor has cut it. Armor cuts a hit by
 * armor / (armor + 400 + 85 x attacker level), to at most 75%; that is the
 * formula WoWSims Forever uses (sim/core/spell_resistances.go). Dodge,
 * parry, block and Defense are not part of it: they change how often a hit
 * lands, not how much health a landed hit takes.
 */
export function effectiveHealth(lines: StatLine[], attackerLevel: number): number {
  const of = (stat: string) => lines.find((l) => l.stat === stat)?.value ?? 0
  const armor = Math.max(0, of('armor'))
  const taken = Math.max(1 - armor / (armor + 400 + 85 * attackerLevel), 0.25)
  return of('health') / taken
}
