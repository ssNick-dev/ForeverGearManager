// Checks every number the app works out against what the game itself
// reported in the export. Three kinds of check, from strictest to loosest:
//
// 1. items: the sum of item and enchant ratings against the game's own
//    GetCombatRating, and base attributes against the game's UnitStat base.
//    Buffs and talents do not touch these, so they must match exactly.
// 2. formula: each derived stat (health, armor, attack power, crit, dodge,
//    parry, block, block value) worked out from the sheet's OWN attributes.
//    Feeding in the game's attributes takes buffs on attributes out of the
//    picture, so what is left is the formula itself plus flat talent or buff
//    amounts, which show as the residual.
// 3. totals: the app's own totals (base + items + enchants, no talents or
//    buffs) against the sheet. The residual is everything the app does not
//    model.
//
// Sources for each formula are cited where the rule lives (baseStats.ts,
// sets.ts). Optional modifiers let a caller add known talents and buffs so
// the residual can be driven to zero, as the tests do for a real export.

import { CLASS_BASE, CONVERSIONS, dodgePerAgility, PRIMARIES, racialBonuses, raceOffsets, RATING_PER, TABLE_LEVEL } from './baseStats'
import { auraModifiers, mergeModifiers, resolveAuras, resolveTalents, talentModifiers } from './modifiers'
import { blockValue, equippedSet, gearTotals, itemsByUid } from './sets'
import type { Snapshot } from '../lib/types'

export type CheckGroup = 'items' | 'formula' | 'totals' | 'armory'
export type CheckStatus = 'match' | 'differs' | 'missing'

export interface Check {
  group: CheckGroup
  stat: string
  label: string
  /** What the app works out. */
  computed: number
  /** What the game reported, or undefined when the export has no such value. */
  game?: number
  unit: '' | '%'
  status: CheckStatus
  /** game - computed. */
  residual?: number
  /** How the computed value was put together. */
  how: string
}

/**
 * Talents and buffs the app does not read from the export, entered by hand.
 * flat adds after everything else; attributeFlat adds to attributes before
 * attributeMultiplier (Blessing of Kings is 1.1); armorFlat is bonus armor.
 */
export interface Modifiers {
  attributeFlat?: Partial<Record<string, number>>
  attributeMultiplier?: number | Partial<Record<string, number>>
  flat?: Partial<Record<string, number>>
}

/** Combat rating indices of the modern API (CR_* constants). */
export const COMBAT_RATING: Record<string, number> = {
  defense: 2,
  dodge: 3,
  parry: 4,
  block: 5,
  hit: 6,
  crit: 9,
  expertise: 24,
}

const LABELS: Record<string, string> = {
  strength: 'Strength', agility: 'Agility', stamina: 'Stamina', intellect: 'Intellect', spirit: 'Spirit',
  health: 'Health', armor: 'Armor', attackPower: 'Attack Power', blockValue: 'Block Value',
  hit: 'Hit', crit: 'Crit', expertise: 'Expertise', dodge: 'Dodge', parry: 'Parry', block: 'Block', defense: 'Defense',
}

const SHEET_KEY: Record<string, string> = { health: 'healthMax' }

function sheetValue(snapshot: Snapshot, stat: string): number | undefined {
  const v = snapshot.sheet[SHEET_KEY[stat] ?? stat]
  return typeof v === 'number' ? v : undefined
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function check(group: CheckGroup, stat: string, computed: number, game: number | undefined, unit: '' | '%', how: string, label?: string): Check {
  computed = round2(computed)
  if (game === undefined) return { group, stat, label: label ?? LABELS[stat] ?? stat, computed, unit, status: 'missing', how }
  const residual = round2(game - computed)
  // The game rounds percents to two places; allow that much either way.
  const tolerance = unit === '%' ? 0.011 : 0
  return {
    group, stat, label: label ?? LABELS[stat] ?? stat, computed, game, unit,
    status: Math.abs(residual) <= tolerance ? 'match' : 'differs', residual, how,
  }
}

/** Health from Stamina: the first 20 points give 1 each, the rest 15 (WoWSims character.go, EV-0245). */
export function healthFromStamina(baseHealth: number, stamina: number): number {
  return baseHealth + Math.min(stamina, 20) + Math.max(0, stamina - 20) * CONVERSIONS.healthPerStamina
}

/**
 * Runs every check the export allows. Returns an empty list when the
 * character is not level 60 or its class or race has no table, since only
 * level 60 bases are known.
 */
export function validateSnapshot(snapshot: Snapshot, modifiers: Modifiers = {}): Check[] {
  const classToken = snapshot.character.class ?? ''
  const row = CLASS_BASE[classToken]
  const race = raceOffsets(snapshot.character.race, snapshot.character.raceName)
  if (snapshot.character.level !== TABLE_LEVEL || !row || !race) return []
  const racial = racialBonuses(snapshot.character.race)
  const byUid = itemsByUid(snapshot.items)
  const worn = equippedSet(snapshot)
  const gear = gearTotals(worn, byUid)
  const g = (s: string) => gear[s] ?? 0
  const f = (s: string) => modifiers.flat?.[s] ?? 0
  const offHand = worn.offHand ? byUid.get(worn.offHand) : undefined
  const shield = offHand?.slot === 'Shield'
  const out: Check[] = []

  // 1. Items and base attributes against the game's own raw numbers.
  const base = snapshot.sheet.base as Record<string, number> | undefined
  for (const stat of PRIMARIES) {
    out.push(check('items', stat, row[stat] + (race[stat] ?? 0), base?.[stat], '', 'Class base + race offset (WoWSims Forever base_stats.go)', `Base ${LABELS[stat]}`))
  }
  const ratings = snapshot.sheet.ratings as Record<string, number> | undefined
  const bonuses = snapshot.sheet.ratingBonuses as Record<string, number> | undefined
  for (const [stat, index] of Object.entries(COMBAT_RATING)) {
    // Item "+N Defense" is Defense skill, which the game does not report as a rating.
    if (stat === 'defense') continue
    const game = ratings?.[index]
    if (game === undefined && !g(stat)) continue
    out.push(check('items', stat, g(stat), game ?? 0, '', 'Sum of item ratings', `${LABELS[stat]} rating`))
    if (bonuses?.[index] !== undefined && game) {
      const per = RATING_PER[stat as keyof typeof RATING_PER]
      out.push(check('items', stat, game / per, bonuses[index], '%', `Game rating / ${per} per 1% at level 60`, `${LABELS[stat]} from rating`))
    }
  }

  // 2. Derived stats from the sheet's own attributes.
  const sheetStr = sheetValue(snapshot, 'strength')
  const sheetAgi = sheetValue(snapshot, 'agility')
  const sheetSta = sheetValue(snapshot, 'stamina')
  const defense = CONVERSIONS.baseDefense + Math.floor(g('defense') / RATING_PER.defense) + f('defense')
  const fromDefense = (defense - CONVERSIONS.baseDefense) * CONVERSIONS.avoidancePerDefense
  if (sheetSta !== undefined) {
    out.push(check('formula', 'health', healthFromStamina(row.health, sheetSta) + f('health'), sheetValue(snapshot, 'health'), '', `${row.health} + Stamina ${sheetSta} (20 at 1, rest at ${CONVERSIONS.healthPerStamina})`))
  }
  if (sheetAgi !== undefined) {
    out.push(check('formula', 'armor', g('armor') + sheetAgi * CONVERSIONS.armorPerAgility + f('armor'), sheetValue(snapshot, 'armor'), '', `Items and enchants ${g('armor')} + Agility ${sheetAgi} x ${CONVERSIONS.armorPerAgility}`))
    out.push(check('formula', 'crit',
      row.baseCrit + racial.crit + sheetAgi * row.critPerAgility + g('crit') / RATING_PER.crit + f('crit'),
      sheetValue(snapshot, 'crit'), '%', `${row.baseCrit} base + Agility ${sheetAgi} x ${row.critPerAgility} + ${g('crit')} rating / ${RATING_PER.crit}`))
    out.push(check('formula', 'dodge',
      row.baseDodge + racial.dodge + sheetAgi * dodgePerAgility(classToken) + g('dodge') / RATING_PER.dodge + fromDefense + f('dodge'),
      sheetValue(snapshot, 'dodge'), '%', `Agility ${sheetAgi} x ${dodgePerAgility(classToken)}${racial.dodge ? ` + ${racial.dodge} racial` : ''} + Defense ${defense} above 300 x 0.04`))
  }
  if (sheetStr !== undefined && row.apPerStrength !== undefined) {
    out.push(check('formula', 'attackPower', row.attackPower + sheetStr * row.apPerStrength + g('attackPower') + f('attackPower'), sheetValue(snapshot, 'attackPower'), '', `${row.attackPower} + Strength ${sheetStr} x ${row.apPerStrength} + items ${g('attackPower')}`))
  }
  if (row.canParry) {
    out.push(check('formula', 'parry', CONVERSIONS.baseParry + g('parry') / RATING_PER.parry + fromDefense + f('parry'), sheetValue(snapshot, 'parry'), '%', `5 base + Defense ${defense} above 300 x 0.04`))
  }
  if (row.canBlock && shield) {
    out.push(check('formula', 'block', CONVERSIONS.baseBlock + g('block') / RATING_PER.block + fromDefense + f('block'), sheetValue(snapshot, 'block'), '%', `5 base + ${g('block')} rating / ${RATING_PER.block} + Defense ${defense} above 300 x 0.04`))
    if (sheetStr !== undefined) {
      out.push(check('formula', 'blockValue', blockValue(g('blockValue'), sheetStr) + f('blockValue'), sheetValue(snapshot, 'blockValue'), '', `Shield and items ${g('blockValue')} + Strength ${sheetStr} / 20 - 1, rounded down`))
    }
  }

  // 3. Attribute totals: base + items + enchants (+ modifiers) against the sheet.
  for (const stat of PRIMARIES) {
    const spirit = stat === 'spirit' ? racial.spiritMultiplier : 1
    const m = modifiers.attributeMultiplier
    const multiplier = typeof m === 'number' ? m : m?.[stat] ?? 1
    const value = Math.floor(0.00005 + (row[stat] + (race[stat] ?? 0) + g(stat) + (modifiers.attributeFlat?.[stat] ?? 0)) * spirit * multiplier)
    out.push(check('totals', stat, value, sheetValue(snapshot, stat), '', `Base ${row[stat] + (race[stat] ?? 0)} + items and enchants ${g(stat)}`))
  }
  return out
}

/**
 * The talents and buffs in the export (addon 0.1.4 and later), as modifiers
 * for validateSnapshot, so their share is no longer left as a difference.
 */
export function exportedModifiers(snapshot: Snapshot): Modifiers {
  const byUid = itemsByUid(snapshot.items)
  const worn = equippedSet(snapshot)
  const offHand = worn.offHand ? byUid.get(worn.offHand) : undefined
  const talents = resolveTalents(snapshot.character.class, snapshot.talents, {
    mainHand: worn.mainHand ? byUid.get(worn.mainHand) : undefined,
    shield: offHand?.slot === 'Shield',
  })
  return mergeModifiers(talentModifiers(talents), auraModifiers(resolveAuras(snapshot.auras)))
}

export function summarize(checks: Check[]): Record<CheckStatus, number> {
  const counts: Record<CheckStatus, number> = { match: 0, differs: 0, missing: 0 }
  for (const c of checks) counts[c.status]++
  return counts
}
