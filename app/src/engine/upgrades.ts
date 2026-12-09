// Upgrade finder: ranks items the character does not own against what it
// wears, by a weighted sum of stats.
//
// No weight is typed in here. The presets are the stat weights WoWSims
// Forever publishes for each spec, measured with its simulator, and copied
// by scripts/gen_game_data.py into data/weights.json. A player can enter
// their own weights; those are theirs and are stored in their browser only.

import classRuleData from '../data/classRules.json'
import weightData from '../data/weights.json'
import type { DbItem } from '../lib/itemdb'
import type { ItemInstance, Snapshot } from '../lib/types'
import { equippedSet, itemsByUid } from './sets'

export type Weights = Record<string, number>

export interface Goal {
  id: string
  /** Spec the weights were measured for: "Protection", "DPS". */
  spec: string
  /** WoWSims' name for the preset: "Pre-BiS - Balanced". */
  label: string
  weights: Weights
}

const WEIGHTS = weightData as unknown as { source: string; classes: Record<string, Goal[]> }

/** Where the presets come from, as "wowsims/forever@commit". */
export const WEIGHTS_SOURCE = WEIGHTS.source

/** Published presets for a class; empty when WoWSims has none for it. */
export function goalsFor(classToken: string | undefined): Goal[] {
  return WEIGHTS.classes[classToken ?? ''] ?? []
}

/**
 * Weapon damage per second is weighed by the hand the weapon goes in, as
 * WoWSims does: main hand, off hand and ranged each have their own weight.
 */
function dpsWeight(weights: Weights, slotId: string): number {
  if (slotId === 'offHand') return weights.offHandDps ?? 0
  if (slotId === 'ranged') return weights.rangedDps ?? 0
  return weights.dps ?? 0
}

export function scoreStats(stats: Record<string, number>, weights: Weights, slotId = ''): number {
  let total = 0
  for (const [stat, value] of Object.entries(stats)) {
    total += value * (stat === 'dps' ? dpsWeight(weights, slotId) : weights[stat] ?? 0)
  }
  return Math.round(total * 100) / 100
}

/** Slots as the finder shows them. Rings and trinkets are one entry each. */
export const UPGRADE_SLOTS: { id: string; label: string; accepts: string[]; setSlots: string[] }[] = [
  { id: 'head', label: 'Head', accepts: ['Head'], setSlots: ['head'] },
  { id: 'neck', label: 'Neck', accepts: ['Neck'], setSlots: ['neck'] },
  { id: 'shoulder', label: 'Shoulder', accepts: ['Shoulder'], setSlots: ['shoulder'] },
  { id: 'back', label: 'Back', accepts: ['Back'], setSlots: ['back'] },
  { id: 'chest', label: 'Chest', accepts: ['Chest'], setSlots: ['chest'] },
  { id: 'wrist', label: 'Wrist', accepts: ['Wrist'], setSlots: ['wrist'] },
  { id: 'hands', label: 'Hands', accepts: ['Hands'], setSlots: ['hands'] },
  { id: 'waist', label: 'Waist', accepts: ['Waist'], setSlots: ['waist'] },
  { id: 'legs', label: 'Legs', accepts: ['Legs'], setSlots: ['legs'] },
  { id: 'feet', label: 'Feet', accepts: ['Feet'], setSlots: ['feet'] },
  { id: 'finger', label: 'Rings', accepts: ['Finger'], setSlots: ['finger1', 'finger2'] },
  { id: 'trinket', label: 'Trinkets', accepts: ['Trinket'], setSlots: ['trinket1', 'trinket2'] },
  { id: 'mainHand', label: 'Main Hand', accepts: ['Main Hand', 'One-Hand'], setSlots: ['mainHand'] },
  { id: 'twoHand', label: 'Two-Hand', accepts: ['Two-Hand'], setSlots: ['mainHand'] },
  { id: 'offHand', label: 'Off Hand', accepts: ['Off Hand', 'One-Hand', 'Shield'], setSlots: ['offHand'] },
  { id: 'ranged', label: 'Ranged', accepts: ['Ranged', 'Relic'], setSlots: ['ranged'] },
]

// What each class can equip, from WoWSims Forever's generated capabilities
// table (data/classRules.json). For a weapon type, the value says whether
// the class can also use its two-handed kind.
interface ClassRules {
  armor: number
  weapons: Record<string, boolean>
  ranged: string[]
  shield: boolean
  dualWield: boolean
}
const CLASS_RULES = classRuleData as unknown as Record<string, ClassRules>

/** Why the character cannot use the item, or undefined when it can. */
export function unusable(item: DbItem, snapshot: Snapshot, slotId: string): string | undefined {
  const { class: classToken, level, faction } = snapshot.character
  if (item.c && classToken && !item.c.includes(classToken)) return 'other classes only'
  if (item.f === 1 && faction === 'Horde') return 'Alliance only'
  if (item.f === 2 && faction === 'Alliance') return 'Horde only'
  if (item.r && level && item.r > level) return `needs level ${item.r}`
  const rules = CLASS_RULES[classToken ?? '']
  if (!rules) return undefined
  if (item.s === 'Shield') return rules.shield ? undefined : 'cannot use shields'
  if (item.s === 'Ranged' || item.s === 'Relic') return item.w && !rules.ranged.includes(item.w) ? `cannot use ${item.w}` : undefined
  if (item.w && item.w !== 'Held') {
    if (!(item.w in rules.weapons)) return `cannot use ${item.w}`
    if (item.s === 'Two-Hand' && !rules.weapons[item.w]) return `cannot use two-handed ${item.w}`
    if (slotId === 'offHand' && !rules.dualWield) return 'cannot dual wield'
    return undefined
  }
  // Cloaks are cloth for everyone; other armor is capped by class.
  if (item.a && item.s !== 'Back' && item.a > rules.armor) return 'armor type too heavy'
  return undefined
}

export interface Upgrade {
  item: DbItem
  score: number
  /** Score above the item it would replace. */
  gain: number
  /** Stat changes against the replaced item, for the stats the goal weighs. */
  changes: [string, number][]
  owned: boolean
}

export interface UpgradeResult {
  /** The worn item a new one would replace: the weakest in the slot. */
  replaces?: ItemInstance
  replacesScore: number
  list: Upgrade[]
}

export interface UpgradeOptions {
  includeOwned?: boolean
  includeUnusable?: boolean
  /** Highest content phase to include. */
  maxPhase?: number
  sources?: ReadonlySet<string>
  limit?: number
}

export function findUpgrades(
  snapshot: Snapshot,
  items: DbItem[],
  slotId: string,
  weights: Weights,
  options: UpgradeOptions = {},
): UpgradeResult {
  const slot = UPGRADE_SLOTS.find((s) => s.id === slotId)
  if (!slot) return { replacesScore: 0, list: [] }
  const byUid = itemsByUid(snapshot.items)
  const worn = equippedSet(snapshot)
  let replaces: ItemInstance | undefined
  let replacesScore = 0
  let emptySlot = false
  for (const setSlot of slot.setSlots) {
    const item = worn[setSlot] ? byUid.get(worn[setSlot]!) : undefined
    if (!item) {
      emptySlot = true
      continue
    }
    const score = scoreStats(item.stats, weights, slotId)
    if (!replaces || score < replacesScore) {
      replaces = item
      replacesScore = score
    }
  }
  // An empty slot is the one to fill, and anything beats nothing.
  if (emptySlot) {
    replaces = undefined
    replacesScore = 0
  }
  const ownedIds = new Set(snapshot.items.map((i) => i.itemId))
  const wornIds = new Set(slot.setSlots.map((s) => (worn[s] ? byUid.get(worn[s]!)?.itemId : undefined)))
  const list: Upgrade[] = []
  for (const item of items) {
    if (!slot.accepts.includes(item.s)) continue
    if (wornIds.has(item.id)) continue
    const owned = ownedIds.has(item.id)
    if (owned && !options.includeOwned) continue
    if ((item.ph ?? 1) > (options.maxPhase ?? 99)) continue
    if (options.sources && !(item.src ?? []).some(([kind]) => options.sources!.has(kind)) && (item.src?.length || !options.sources.has('unknown'))) continue
    if (!options.includeUnusable && unusable(item, snapshot, slotId)) continue
    const score = scoreStats(item.st, weights, slotId)
    if (score <= 0) continue
    const changes: [string, number][] = []
    for (const stat of Object.keys(weights)) {
      if (!weights[stat] || stat === 'offHandDps' || stat === 'rangedDps') continue
      if (stat === 'dps' && !dpsWeight(weights, slotId)) continue
      const diff = Math.round(((item.st[stat] ?? 0) - (replaces?.stats[stat] ?? 0)) * 100) / 100
      if (diff) changes.push([stat, diff])
    }
    if (!weights.dps && dpsWeight(weights, slotId)) {
      const diff = Math.round(((item.st.dps ?? 0) - (replaces?.stats.dps ?? 0)) * 100) / 100
      if (diff) changes.push(['dps', diff])
    }
    list.push({ item, score, gain: Math.round((score - replacesScore) * 100) / 100, changes, owned })
  }
  list.sort((a, b) => b.score - a.score || b.item.l - a.item.l || a.item.id - b.item.id)
  return { replaces, replacesScore, list: list.slice(0, options.limit ?? 60) }
}
