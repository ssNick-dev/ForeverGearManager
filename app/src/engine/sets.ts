import {
  CLASS_BASE, CONVERSIONS, dodgePerAgility, PRIMARIES, racialBonuses, raceOffsets, RATING_PER, TABLE_LEVEL,
} from './baseStats'
import {
  auraModifiers, emptyModifiers, mergeModifiers, resolveAuras, resolveTalents, talentModifiers, type Modifiers,
} from './modifiers'
import { RULES } from './rules'
import { enchantStats } from '../lib/stats'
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

/**
 * Slots that are worn but never count: a shirt and a tabard carry no stats,
 * so the optimizer, the item level and the simulator leave them alone.
 */
export const COSMETIC_SLOTS: SetSlot[] = [
  { id: 'shirt', label: 'Shirt', accepts: ['Shirt'], gameSlot: 4 },
  { id: 'tabard', label: 'Tabard', accepts: ['Tabard'], gameSlot: 19 },
]

/** Every slot on the character frame. */
export const ALL_SLOTS: SetSlot[] = [...SET_SLOTS, ...COSMETIC_SLOTS]

const SLOT_BY_ID = new Map(ALL_SLOTS.map((s) => [s.id, s]))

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
    const slot = ALL_SLOTS.find((s) => s.gameSlot === gameSlot)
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

/** Enchant stats, worked out from the tooltip for snapshots imported before they were stored. */
export function enchantStatsOf(item: ItemInstance): Record<string, number> {
  return item.enchantStats ?? enchantStats(item.link, item.tip)
}

export function gearTotals(set: GearSet, byUid: Map<string, ItemInstance>): Record<string, number> {
  const totals: Record<string, number> = {}
  for (const [slotId, uid] of Object.entries(set)) {
    if (slotId === 'offHand' && offHandBlocked(set, byUid)) continue
    const item = uid ? byUid.get(uid) : undefined
    if (!item) continue
    for (const source of [item.stats, enchantStatsOf(item)]) {
      for (const [stat, value] of Object.entries(source)) {
        // Weapon damage per second does not add up across weapons.
        if (stat === 'dps') continue
        totals[stat] = round((totals[stat] ?? 0) + value)
      }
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
  health: 'healthMax',
  attackPower: 'attackPower',
  expertise: 'expertise',
  crit: 'crit',
  dodge: 'dodge',
  parry: 'parry',
  block: 'block',
  blockValue: 'blockValue',
}

/**
 * Where a total's base comes from:
 * table = level 60 class and race base stats plus the conversion rules;
 * sheet = the game's own character total at export, adjusted for swapped gear;
 * rule  = a base that follows from level alone;
 * gear  = no base is known, so the number is the sum over items only.
 */
export type Basis = 'table' | 'sheet' | 'rule' | 'gear'

export interface Total {
  value: number
  unit: '' | '%'
  basis: Basis
}

export interface StatLine extends Total {
  stat: string
  /** Sum over the set's items (a rating for percent stats). */
  gear: number
  /** Change in value compared with the equipped set. */
  delta: number
  /**
   * What the game's sheet showed beyond base and items at export: talents,
   * buffs and anything the tables do not model. Carried over unchanged.
   */
  other?: number
}

function sheetNumber(snapshot: Snapshot, stat: string): number | undefined {
  const value = snapshot.sheet[SHEET_KEYS[stat] ?? '']
  return typeof value === 'number' ? value : undefined
}

function hasShield(set: GearSet, byUid: Map<string, ItemInstance>): boolean {
  const off = set.offHand ? byUid.get(set.offHand) : undefined
  return off?.slot === 'Shield' && !offHandBlocked(set, byUid)
}

type Bonus = Record<string, number>

/**
 * Level 60 totals from class and race base stats plus items. bonus holds
 * flat amounts to add per stat (see StatLine.other).
 */
function tableTotals(
  gear: Record<string, number>,
  classToken: string,
  race: Partial<Record<string, number>>,
  racial: ReturnType<typeof racialBonuses>,
  shield: boolean,
  bonus: Bonus,
  mods: Modifiers = emptyModifiers(),
): Record<string, Total> {
  const row = CLASS_BASE[classToken]
  const g = (stat: string) => gear[stat] ?? 0
  // Talents and buffs (mods.flat) and the legacy sheet correction (bonus).
  const b = (stat: string) => (bonus[stat] ?? 0) + (mods.flat[stat] ?? 0)
  const out: Record<string, Total> = {}
  const put = (stat: string, value: number, unit: '' | '%' = '') => {
    out[stat] = { value: round(value), unit, basis: 'table' }
  }

  for (const stat of PRIMARIES) {
    // Flat buffs go in before percent ones: with Mark of the Wild and
    // Blessing of Kings up, the live sheet matches (base + items + 16) x 1.1.
    const multiplier = (stat === 'spirit' ? racial.spiritMultiplier : 1) * (mods.attributeMultiplier[stat] ?? 1)
    const flat = mods.attributeFlat[stat] ?? 0
    put(stat, Math.floor(round4((row[stat] + (race[stat] ?? 0) + g(stat) + flat) * multiplier)) + (bonus[stat] ?? 0))
  }
  const strength = out.strength.value
  const agility = out.agility.value
  const stamina = out.stamina.value

  // The first 20 Stamina give 1 health each, the rest the full rate.
  const staminaHealth = Math.min(stamina, 20) + Math.max(0, stamina - 20) * CONVERSIONS.healthPerStamina
  put('health', row.health + staminaHealth + b('health'))
  put('armor', g('armor') + agility * CONVERSIONS.armorPerAgility + b('armor'))
  if (row.apPerStrength !== undefined) {
    put('attackPower', row.attackPower + strength * row.apPerStrength + g('attackPower') + b('attackPower'))
  }

  const defense = CONVERSIONS.baseDefense + Math.floor(g('defense') / RATING_PER.defense) + b('defense')
  put('defense', defense)
  const fromDefense = (defense - CONVERSIONS.baseDefense) * CONVERSIONS.avoidancePerDefense

  put('hit', g('hit') / RATING_PER.hit + (mods.flat.hit ?? 0), '%')
  put('expertise', g('expertise') / RATING_PER.expertise + b('expertise'), '%')
  put('crit', row.baseCrit + racial.crit + agility * row.critPerAgility + g('crit') / RATING_PER.crit + b('crit'), '%')
  put(
    'dodge',
    row.baseDodge + racial.dodge + agility * dodgePerAgility(classToken) + g('dodge') / RATING_PER.dodge + fromDefense + b('dodge'),
    '%',
  )
  if (row.canParry) put('parry', CONVERSIONS.baseParry + g('parry') / RATING_PER.parry + fromDefense + b('parry'), '%')
  if (row.canBlock && shield) {
    put('block', CONVERSIONS.baseBlock + g('block') / RATING_PER.block + fromDefense + b('block'), '%')
    put('blockValue', blockValue(g('blockValue'), strength) + b('blockValue'))
  }
  return out
}

/**
 * Block value: 1 per 20 Strength less 1, plus the shield and gear, rounded
 * down. WoWSims Forever unit.go BlockDamageReduction (their evidence EV-0045);
 * matches the live sheet (303 Strength, 38 shield: 52).
 */
export function blockValue(gearBlockValue: number, strength: number): number {
  return Math.floor(Math.max(0, strength * CONVERSIONS.blockValuePerStrength - 1) + gearBlockValue)
}

/** Stats the sheet can correct. Attributes first: the rest derive from them. */
const CORRECTED_FIRST = PRIMARIES as readonly string[]
const CORRECTED_THEN = ['health', 'armor', 'defense', 'attackPower', 'expertise', 'crit', 'dodge', 'parry', 'block', 'blockValue']

export interface TotalsOptions {
  /** Apply the talents in the export. On unless set to false. */
  talents?: boolean
  /** Apply the buffs that were up at export. On unless set to false. */
  buffs?: boolean
  /** Spell ids of buffs to leave out. */
  disabledAuras?: readonly number[]
  /**
   * Add whatever the game's sheet showed beyond base stats and items at
   * export: talents, and any buffs that were active at that moment.
   */
  includeSheetExtras?: boolean
}

function tableBased(set: GearSet, snapshot: Snapshot, byUid: Map<string, ItemInstance>, options: TotalsOptions) {
  const classToken = snapshot.character.class ?? ''
  const race = raceOffsets(snapshot.character.race, snapshot.character.raceName)
  if (snapshot.character.level !== TABLE_LEVEL || !(classToken in CLASS_BASE) || !race) return undefined
  const racial = racialBonuses(snapshot.character.race)

  const worn = equippedSet(snapshot)
  const wornGear = gearTotals(worn, byUid)
  const wornShield = hasShield(worn, byUid)
  const buffMods = options.buffs === false ? emptyModifiers() : auraModifiers(resolveAuras(snapshot.auras), options.disabledAuras)
  const modsFor = (s: GearSet): Modifiers => {
    if (options.talents === false) return buffMods
    const mainHand = s.mainHand ? byUid.get(s.mainHand) : undefined
    const resolved = resolveTalents(classToken, snapshot.talents, { mainHand, shield: hasShield(s, byUid) })
    return mergeModifiers(talentModifiers(resolved), buffMods)
  }
  const wornMods = modsFor(worn)
  const setMods = modsFor(set)
  const compute = (gear: Record<string, number>, shield: boolean, bonus: Bonus, mods: Modifiers = wornMods) =>
    tableTotals(gear, classToken, race, racial, shield, bonus, mods)

  const bonus: Bonus = {}
  if (options.includeSheetExtras) {
    for (const group of [CORRECTED_FIRST, CORRECTED_THEN]) {
      const reference = compute(wornGear, wornShield, bonus)
      for (const stat of group) {
        const seen = sheetNumber(snapshot, stat)
        if (seen !== undefined && reference[stat]) bonus[stat] = round(seen - reference[stat].value)
      }
    }
  }
  const gear = gearTotals(set, byUid)
  return {
    totals: compute(gear, hasShield(set, byUid), bonus, setMods),
    reference: compute(wornGear, wornShield, bonus),
    gear,
    bonus,
  }
}

/**
 * Totals below level 60, where no base stat tables exist. Rating
 * conversions are the same at every level (the game's CombatRatings table
 * is flat), so hit, expertise, parry and block are worked out exactly as at
 * 60. Anything that depends on a per-level base (attributes, health, armor,
 * and the Agility part of crit and dodge) starts from the character's own
 * sheet and moves with the gear change.
 */
function fallbackTotals(
  set: GearSet,
  snapshot: Snapshot,
  byUid: Map<string, ItemInstance>,
): Record<string, Total> {
  const gear = gearTotals(set, byUid)
  const wornGear = gearTotals(equippedSet(snapshot), byUid)
  const g = (stat: string) => gear[stat] ?? 0
  const change = (stat: string) => g(stat) - (wornGear[stat] ?? 0)
  const out: Record<string, Total> = {}
  const put = (stat: string, value: number, basis: Basis, unit: '' | '%' = '') => {
    out[stat] = { value: round(value), unit, basis }
  }

  // Flat stats: the sheet's total moved by the gear change, or items only.
  const handled = new Set(['defense', 'hit', 'expertise', 'crit', 'dodge', 'parry', 'block', 'armor', 'health'])
  for (const stat of new Set([...Object.keys(gear), ...Object.keys(wornGear), ...PRIMARIES])) {
    if (handled.has(stat)) continue
    const seen = sheetNumber(snapshot, stat)
    if (seen !== undefined) put(stat, seen + change(stat), 'sheet')
    else if (stat in gear || stat in wornGear) put(stat, g(stat), 'gear')
  }

  const health = sheetNumber(snapshot, 'health')
  if (health !== undefined) put('health', health + change('stamina') * CONVERSIONS.healthPerStamina, 'sheet')

  const armor = sheetNumber(snapshot, 'armor')
  if (armor !== undefined) put('armor', armor + change('armor') + change('agility') * CONVERSIONS.armorPerAgility, 'sheet')
  else if (g('armor') || wornGear.armor) put('armor', g('armor'), 'gear')

  const level = snapshot.character.level
  const seenDefense = sheetNumber(snapshot, 'defense')
  const baseDefense = level ? level * RULES.baseDefensePerLevel.value : undefined
  let defenseAboveBase = Math.floor(g('defense') / RATING_PER.defense)
  if (seenDefense !== undefined) {
    put('defense', seenDefense + change('defense'), 'sheet')
    if (baseDefense !== undefined) defenseAboveBase = seenDefense + change('defense') - baseDefense
  } else if (baseDefense !== undefined) {
    put('defense', baseDefense + defenseAboveBase, 'rule')
  } else if (g('defense')) {
    put('defense', g('defense'), 'gear')
  }
  const fromDefense = defenseAboveBase * CONVERSIONS.avoidancePerDefense

  put('hit', g('hit') / RATING_PER.hit, 'rule', '%')
  put('expertise', g('expertise') / RATING_PER.expertise, 'rule', '%')

  const row = CLASS_BASE[snapshot.character.class ?? '']
  if (row?.canParry) put('parry', CONVERSIONS.baseParry + g('parry') / RATING_PER.parry + fromDefense, 'rule', '%')
  if (row?.canBlock && hasShield(set, byUid)) {
    put('block', CONVERSIONS.baseBlock + g('block') / RATING_PER.block + fromDefense, 'rule', '%')
  }

  // Crit and dodge have an Agility part whose per-level rate is not known.
  // With the sheet's percent, only the rating and Defense changes are applied.
  const wornDefenseChange = change('defense') * CONVERSIONS.avoidancePerDefense
  const dodge = snapshot.sheet.dodge
  if (typeof dodge === 'number') put('dodge', dodge + change('dodge') / RATING_PER.dodge + wornDefenseChange, 'sheet', '%')
  else if (g('dodge') || wornGear.dodge) put('dodge', g('dodge') / RATING_PER.dodge, 'gear', '%')
  const crit = snapshot.sheet.crit
  if (typeof crit === 'number') put('crit', crit + change('crit') / RATING_PER.crit, 'sheet', '%')
  else if (g('crit') || wornGear.crit) put('crit', g('crit') / RATING_PER.crit, 'gear', '%')

  return out
}

/**
 * Every total is item stats plus a base. At level 60 the base comes from
 * class and race tables and the conversion rules. Below 60 no tables exist,
 * so per-level bases are read from the character's own sheet; see
 * fallbackTotals.
 */
export function statLines(set: GearSet, snapshot: Snapshot, options: TotalsOptions = {}): StatLine[] {
  const byUid = itemsByUid(snapshot.items)
  const table = tableBased(set, snapshot, byUid, options)
  const gear = table?.gear ?? gearTotals(set, byUid)
  let totals: Record<string, Total>
  let reference: Record<string, Total>
  if (table) {
    totals = table.totals
    reference = table.reference
  } else {
    totals = fallbackTotals(set, snapshot, byUid)
    reference = fallbackTotals(equippedSet(snapshot), snapshot, byUid)
  }
  const stats = new Set([...Object.keys(totals), ...Object.keys(reference)])
  const lines: StatLine[] = []
  for (const stat of stats) {
    const now = totals[stat] ?? { ...reference[stat], value: 0 }
    const line: StatLine = {
      stat,
      ...now,
      gear: gear[stat] ?? 0,
      delta: round(now.value - (reference[stat]?.value ?? 0)),
    }
    const other = table?.bonus[stat]
    if (other) line.other = other
    lines.push(line)
  }
  return lines
}

export interface BaselineResult {
  stat: string
  min: number
  value: number
  unit: '' | '%'
  basis: Basis
  met: boolean
  margin: number
}

export function checkBaselines(baselines: Record<string, number>, lines: StatLine[]): BaselineResult[] {
  return Object.entries(baselines).map(([stat, min]) => {
    const line = lines.find((l) => l.stat === stat)
    const value = line?.value ?? 0
    return {
      stat,
      min,
      value,
      unit: line?.unit ?? '',
      basis: line?.basis ?? 'gear',
      met: value >= min,
      margin: round(value - min),
    }
  })
}

/**
 * One row of the stat priorities: a stat, whether it counts, and the range a
 * set must land in. The order of the rows is the priority order.
 */
export interface StatGoal {
  stat: string
  on: boolean
  /** The set must reach this. */
  min?: number
  /** More than this is wasted: the set still passes, and the surplus earns nothing. */
  max?: number
}

export interface GoalResult extends StatGoal {
  value: number
  unit: '' | '%'
  basis: Basis
  /** True when the row is off, has no minimum, or the minimum is reached. */
  met: boolean
  /** How far under the minimum, 0 when met. */
  short: number
  /** How far over the maximum, 0 when inside it. */
  over: number
}

export function checkGoals(goals: StatGoal[], lines: StatLine[]): GoalResult[] {
  return goals.map((goal) => {
    const line = lines.find((l) => l.stat === goal.stat)
    const value = line?.value ?? 0
    const short = goal.on && goal.min !== undefined && value < goal.min ? round(goal.min - value) : 0
    const over = goal.on && goal.max !== undefined && value > goal.max ? round(value - goal.max) : 0
    return { ...goal, value, unit: line?.unit ?? '', basis: line?.basis ?? 'gear', met: short === 0, short, over }
  })
}

/** Moves a row up (-1) or down (+1) in the priority order. */
export function moveGoal(goals: StatGoal[], stat: string, by: -1 | 1): StatGoal[] {
  const from = goals.findIndex((g) => g.stat === stat)
  const to = from + by
  if (from < 0 || to < 0 || to >= goals.length) return goals
  const out = [...goals]
  ;[out[from], out[to]] = [out[to], out[from]]
  return out
}

/** Keeps a row's range in order when one end is typed or dragged past the other. */
export function withRange(goal: StatGoal, end: 'min' | 'max', value: number | undefined): StatGoal {
  const next = { ...goal, [end]: value === undefined ? undefined : Math.max(0, value) }
  if (next.min !== undefined && next.max !== undefined && next.min > next.max) {
    if (end === 'min') next.max = next.min
    else next.min = next.max
  }
  return next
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

/** Clears binary noise (329.99999999999994) before a floor. */
function round4(n: number): number {
  return Math.round(n * 10000) / 10000
}
