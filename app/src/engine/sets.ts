import { RULES } from './rules'
import type { ItemInstance, Snapshot } from '../lib/types'

export interface SetSlot {
  id: string
  label: string
  /** Item slot names (from lib/stats) that fit here. */
  accepts: string[]
  /** Inventory slot number the game uses, for reading the equipped set. */
  gameSlot: number
}

export const SET_SLOTS: SetSlot[] = [
  { id: 'head', label: 'Head', accepts: ['Head'], gameSlot: 1 },
  { id: 'neck', label: 'Neck', accepts: ['Neck'], gameSlot: 2 },
  { id: 'shoulder', label: 'Shoulder', accepts: ['Shoulder'], gameSlot: 3 },
  { id: 'back', label: 'Back', accepts: ['Back'], gameSlot: 15 },
  { id: 'chest', label: 'Chest', accepts: ['Chest'], gameSlot: 5 },
  { id: 'wrist', label: 'Wrist', accepts: ['Wrist'], gameSlot: 9 },
  { id: 'hands', label: 'Hands', accepts: ['Hands'], gameSlot: 10 },
  { id: 'waist', label: 'Waist', accepts: ['Waist'], gameSlot: 6 },
  { id: 'legs', label: 'Legs', accepts: ['Legs'], gameSlot: 7 },
  { id: 'feet', label: 'Feet', accepts: ['Feet'], gameSlot: 8 },
  { id: 'finger1', label: 'Ring 1', accepts: ['Finger'], gameSlot: 11 },
  { id: 'finger2', label: 'Ring 2', accepts: ['Finger'], gameSlot: 12 },
  { id: 'trinket1', label: 'Trinket 1', accepts: ['Trinket'], gameSlot: 13 },
  { id: 'trinket2', label: 'Trinket 2', accepts: ['Trinket'], gameSlot: 14 },
  { id: 'mainHand', label: 'Main Hand', accepts: ['Main Hand', 'One-Hand', 'Two-Hand'], gameSlot: 16 },
  { id: 'offHand', label: 'Off Hand', accepts: ['Off Hand', 'One-Hand', 'Shield'], gameSlot: 17 },
  { id: 'ranged', label: 'Ranged', accepts: ['Ranged', 'Relic'], gameSlot: 18 },
]

const SLOT_BY_ID = new Map(SET_SLOTS.map((s) => [s.id, s]))

/** A set maps slot id to the uid of the item worn there. */
export type GearSet = Record<string, string | undefined>

export function itemsByUid(items: ItemInstance[]): Map<string, ItemInstance> {
  return new Map(items.map((i) => [i.uid, i]))
}

/** The set the character had on when it was exported. */
export function equippedSet(snapshot: Snapshot): GearSet {
  const set: GearSet = {}
  for (const item of snapshot.items) {
    if (item.location !== 'equipped') continue
    const gameSlot = Number(item.uid.split(':')[2])
    const slot = SET_SLOTS.find((s) => s.gameSlot === gameSlot)
    if (slot) set[slot.id] = item.uid
  }
  return set
}

export function candidates(slotId: string, items: ItemInstance[]): ItemInstance[] {
  const slot = SLOT_BY_ID.get(slotId)
  if (!slot) return []
  return items.filter((i) => i.slot !== null && slot.accepts.includes(i.slot))
}

/**
 * Puts an item in a slot (or empties it) and keeps the set wearable: one
 * physical item cannot sit in two slots, and a two-hander excludes an
 * off hand.
 */
export function assign(set: GearSet, slotId: string, item: ItemInstance | null): GearSet {
  const next: GearSet = { ...set }
  if (!item) {
    delete next[slotId]
    return next
  }
  for (const [otherId, uid] of Object.entries(next)) {
    if (uid === item.uid) delete next[otherId]
  }
  next[slotId] = item.uid
  if (slotId === 'mainHand' && item.slot === 'Two-Hand') delete next.offHand
  return next
}

/** True when the main hand holds a two-hander, so the off hand must stay empty. */
export function offHandBlocked(set: GearSet, byUid: Map<string, ItemInstance>): boolean {
  const main = set.mainHand ? byUid.get(set.mainHand) : undefined
  return main?.slot === 'Two-Hand'
}

export function gearTotals(set: GearSet, byUid: Map<string, ItemInstance>): Record<string, number> {
  const totals: Record<string, number> = {}
  for (const [slotId, uid] of Object.entries(set)) {
    if (slotId === 'offHand' && offHandBlocked(set, byUid)) continue
    const item = uid ? byUid.get(uid) : undefined
    if (!item) continue
    for (const [stat, value] of Object.entries(item.stats)) {
      // Weapon damage per second does not add up across weapons.
      if (stat === 'dps') continue
      totals[stat] = round((totals[stat] ?? 0) + value)
    }
  }
  return totals
}

/** Stats whose character total the game reports directly on the sheet. */
const SHEET_KEYS: Record<string, string> = {
  stamina: 'stamina',
  strength: 'strength',
  agility: 'agility',
  intellect: 'intellect',
  spirit: 'spirit',
  armor: 'armor',
  defense: 'defense',
}

export interface StatLine {
  stat: string
  /** Sum over the set's items. */
  gear: number
  /** Change in the gear sum compared with the equipped set. */
  delta: number
  /**
   * Estimated character total with this set on. Only present for stats the
   * game reported on the sheet at export time.
   */
  total?: number
}

/**
 * Character totals are estimated without knowing race, talents or buffs:
 * whatever the sheet showed beyond the equipped gear is treated as a fixed
 * base and the set's gear is added on top. Exact for stats that add up
 * linearly, and it carries any buffs that were active at export.
 */
export function statLines(set: GearSet, snapshot: Snapshot): StatLine[] {
  const byUid = itemsByUid(snapshot.items)
  const worn = gearTotals(equippedSet(snapshot), byUid)
  const gear = gearTotals(set, byUid)
  const stats = new Set([...Object.keys(worn), ...Object.keys(gear)])
  const lines: StatLine[] = []
  for (const stat of stats) {
    const line: StatLine = { stat, gear: gear[stat] ?? 0, delta: round((gear[stat] ?? 0) - (worn[stat] ?? 0)) }
    const sheetValue = snapshot.sheet[SHEET_KEYS[stat] ?? '']
    if (typeof sheetValue === 'number') line.total = round(sheetValue + line.delta)
    lines.push(line)
  }
  return lines
}

/** Estimated maximum health with the set on, or undefined if the sheet lacks health. */
export function estimatedHealth(set: GearSet, snapshot: Snapshot): number | undefined {
  const health = snapshot.sheet.healthMax
  if (typeof health !== 'number') return undefined
  const stamina = statLines(set, snapshot).find((l) => l.stat === 'stamina')
  return Math.round(health + (stamina?.delta ?? 0) * RULES.healthPerStamina.value)
}

export interface BaselineResult {
  stat: string
  min: number
  value: number
  /** Whether value is the character total or only the gear sum. */
  basis: 'total' | 'gear'
  met: boolean
  margin: number
}

export function checkBaselines(baselines: Record<string, number>, lines: StatLine[], health?: number): BaselineResult[] {
  return Object.entries(baselines).map(([stat, min]) => {
    let value: number
    let basis: 'total' | 'gear'
    if (stat === 'health') {
      value = health ?? 0
      basis = 'total'
    } else {
      const line = lines.find((l) => l.stat === stat)
      value = line?.total ?? line?.gear ?? 0
      basis = line?.total !== undefined ? 'total' : 'gear'
    }
    return { stat, min, value, basis, met: value >= min, margin: round(value - min) }
  })
}

/** Identity that survives re-imports, unlike a uid, which is a bag position. */
export function stableKey(item: ItemInstance): string {
  return item.link ?? `item:${item.itemId}`
}

export type SavedSet = Record<string, string>

export function toSaved(set: GearSet, byUid: Map<string, ItemInstance>): SavedSet {
  const saved: SavedSet = {}
  for (const [slotId, uid] of Object.entries(set)) {
    const item = uid ? byUid.get(uid) : undefined
    if (item) saved[slotId] = stableKey(item)
  }
  return saved
}

/** Rebuilds a saved set from current items. Slots whose item is gone are listed in missing. */
export function fromSaved(saved: SavedSet, items: ItemInstance[]): { set: GearSet; missing: string[] } {
  const set: GearSet = {}
  const missing: string[] = []
  const used = new Set<string>()
  for (const [slotId, key] of Object.entries(saved)) {
    const match = candidates(slotId, items).find((i) => stableKey(i) === key && !used.has(i.uid))
    if (match) {
      set[slotId] = match.uid
      used.add(match.uid)
    } else {
      missing.push(SLOT_BY_ID.get(slotId)?.label ?? slotId)
    }
  }
  return { set, missing }
}

function round(n: number): number {
  return Math.round(n * 100) / 100
}
