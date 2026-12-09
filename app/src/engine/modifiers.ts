// Talents and buffs: what they add to the character sheet.
//
// Every amount comes from generated data (scripts/gen_game_data.py), which
// reads WoWSims Forever's spell tables, themselves generated from the game
// files. Only effects that show on the character sheet are modelled; a
// talent or buff with none of those is listed but adds nothing.

import auraData from '../data/auras.json'
import talentData from '../data/talents.json'
import { PRIMARIES } from './baseStats'
import type { AuraInfo, ItemInstance, TalentPoint } from '../lib/types'

/** stat: flat attribute; statPct: attribute percent; flat: straight onto a sheet number. */
type EffectKind = 'stat' | 'statPct' | 'flat'
type TalentEffect = [EffectKind, string, number[]]
type AuraEffect = [EffectKind, string, number]

export interface TalentDef {
  n: string
  r: number
  c: number
  m: number
  id: number
  /** TraitDefinition id. */
  d?: number
  /** Row and column of the talent that must be at full rank first. */
  p?: [number, number]
  /** Icon name. */
  i?: string
  fx?: TalentEffect[]
  /** Item class (2 weapon, 4 armor) and subclass bit mask the talent needs equipped. */
  eq?: [number, number]
}
export interface TreeDef {
  name: string
  talents: TalentDef[]
}

const TREES = talentData as unknown as Record<string, TreeDef[]>

/** The class's talent trees, empty when the app has none for it. */
export function talentTrees(classToken: string | undefined): TreeDef[] {
  return TREES[classToken ?? ''] ?? []
}
const AURAS = auraData as unknown as Record<string, [string, AuraEffect[]]>

/**
 * Buffs the game files WoWSims reads do not carry. Amounts here are observed
 * on a live character, and say so.
 */
const OBSERVED_AURAS: Record<string, [string, AuraEffect[]]> = {
  // Might of Stormwind: sheet health was exactly 300 above the formula with
  // it up (level 60 Warrior, build 71346). Its haste does not show on the sheet.
  '460939': ['Might of Stormwind', [['flat', 'health', 300]]],
}

export interface Modifiers {
  /** Added to an attribute before any percent. */
  attributeFlat: Record<string, number>
  /** Percent multipliers per attribute, as factors (1.1 for +10%). */
  attributeMultiplier: Record<string, number>
  /** Added straight to a sheet number: percents for crit, dodge and so on. */
  flat: Record<string, number>
}

export function emptyModifiers(): Modifiers {
  return { attributeFlat: {}, attributeMultiplier: {}, flat: {} }
}

function statsOf(name: string): readonly string[] {
  return name === 'all' ? PRIMARIES : name.split('+')
}

function add(into: Modifiers, kind: EffectKind, stat: string, amount: number): void {
  if (kind === 'flat') {
    into.flat[stat] = (into.flat[stat] ?? 0) + amount
    return
  }
  for (const s of statsOf(stat)) {
    if (kind === 'stat') into.attributeFlat[s] = (into.attributeFlat[s] ?? 0) + amount
    else into.attributeMultiplier[s] = (into.attributeMultiplier[s] ?? 1) * (1 + amount / 100)
  }
}

export function mergeModifiers(...list: Modifiers[]): Modifiers {
  const out = emptyModifiers()
  for (const m of list) {
    for (const [s, v] of Object.entries(m.attributeFlat)) out.attributeFlat[s] = (out.attributeFlat[s] ?? 0) + v
    for (const [s, v] of Object.entries(m.attributeMultiplier)) out.attributeMultiplier[s] = (out.attributeMultiplier[s] ?? 1) * v
    for (const [s, v] of Object.entries(m.flat)) out.flat[s] = (out.flat[s] ?? 0) + v
  }
  return out
}

const UNITS: Record<string, string> = { crit: '%', hit: '%', dodge: '%', parry: '%', block: '%' }
const NAMES: Record<string, string> = {
  all: 'all attributes', attackPower: 'Attack Power', armor: 'Armor', health: 'Health', defense: 'Defense',
  crit: 'crit', hit: 'hit', dodge: 'dodge', parry: 'parry', block: 'block',
}

export function describeEffect(kind: EffectKind, stat: string, amount: number): string {
  const name = NAMES[stat] ?? stat.split('+').map((s) => s[0].toUpperCase() + s.slice(1)).join(' and ')
  const sign = amount < 0 ? '' : '+'
  if (kind === 'statPct') return `${sign}${amount}% ${name}`
  return `${sign}${amount}${UNITS[stat] ?? ''} ${name}`
}

// --------------------------------------------------------------------------
// Talents
// --------------------------------------------------------------------------

export interface ResolvedTalent {
  tree: string
  name: string
  rank: number
  max: number
  /** What it adds to the sheet at this rank; empty when it has no sheet effect. */
  effects: string[]
  /** Set when the talent needs gear the set does not have, so it adds nothing. */
  inactive?: string
  def?: TalentDef
}

export interface GearContext {
  mainHand?: ItemInstance
  shield: boolean
}

function gearAllows(def: TalentDef, gear: GearContext): string | undefined {
  if (!def.eq) return undefined
  const [itemClass, mask] = def.eq
  if (itemClass === 4) return gear.shield ? undefined : 'needs a shield'
  if (itemClass !== 2) return undefined
  const weapon = gear.mainHand
  if (!weapon) return 'needs a weapon'
  if (weapon.classID !== 2 || weapon.subclassID === undefined) return undefined
  return mask & (1 << weapon.subclassID) ? undefined : 'not with this weapon type'
}

/** True when the app has talent trees for the class. */
export function hasTalentData(classToken: string | undefined): boolean {
  return !!classToken && classToken in TREES
}

/** Finds an exported talent in the trees: its tree's index and its definition. */
export function locateTalent(trees: TreeDef[] | undefined, t: TalentPoint): { tree?: TreeDef; index: number; def?: TalentDef } {
  if (t.def !== undefined) {
    for (const [index, tree] of (trees ?? []).entries()) {
      const def = tree.talents.find((d) => d.d === t.def)
      if (def) return { tree, index, def }
    }
  }
  const index = (trees ?? []).findIndex((x) => x.name === t.tabName)
  const at = index >= 0 ? index : t.tab - 1
  const tree = trees?.[at]
  const byPlace = tree?.talents.find((d) => t.tier !== undefined && t.column !== undefined && d.r === t.tier - 1 && d.c === t.column - 1)
  if (byPlace && (byPlace.n === t.name || !tree?.talents.some((d) => d.n === t.name))) return { tree, index: at, def: byPlace }
  const byName = tree?.talents.find((d) => d.n === t.name)
  if (byName) return { tree, index: at, def: byName }
  for (const [i, other] of (trees ?? []).entries()) {
    const def = other.talents.find((d) => d.n === t.name)
    if (def) return { tree: other, index: i, def }
  }
  return { tree, index: at }
}

/**
 * Matches exported talents to the trees. WoW Forever names a talent by its
 * definition id, which is matched first. Otherwise the game reports tab, tier
 * and column (all from 1): position is tried next, so a translated client
 * works, and the name last.
 */
export function resolveTalents(classToken: string | undefined, talents: TalentPoint[] | undefined, gear: GearContext): ResolvedTalent[] {
  const trees = TREES[classToken ?? '']
  const out: ResolvedTalent[] = []
  for (const t of talents ?? []) {
    if (!t.rank) continue
    const { tree, def } = locateTalent(trees, t)
    const rank = def ? Math.min(t.rank, def.m) : t.rank
    const resolved: ResolvedTalent = {
      tree: tree?.name ?? t.tabName ?? `Tree ${t.tab}`,
      name: def?.n ?? t.name,
      rank,
      max: def?.m ?? t.maxRank ?? rank,
      effects: (def?.fx ?? []).map(([kind, stat, values]) => describeEffect(kind, stat, values[rank - 1] ?? 0)),
      def,
    }
    const blocked = def?.fx ? gearAllows(def, gear) : undefined
    if (blocked) resolved.inactive = blocked
    out.push(resolved)
  }
  return out
}

export function talentModifiers(resolved: ResolvedTalent[]): Modifiers {
  const out = emptyModifiers()
  for (const t of resolved) {
    if (t.inactive) continue
    for (const [kind, stat, values] of t.def?.fx ?? []) add(out, kind, stat, values[t.rank - 1] ?? 0)
  }
  return out
}

/**
 * Reads a talent string in WoWSims' format, as the WowSims Exporter addon
 * writes it: one digit per talent in tree order, trees joined by dashes,
 * trailing zeroes dropped ("02-0505010501-250033120301021351").
 */
export function talentsFromString(classToken: string | undefined, text: string): TalentPoint[] {
  const trees = TREES[classToken ?? ''] ?? []
  const out: TalentPoint[] = []
  text.split('-').forEach((digits, treeIndex) => {
    const tree = trees[treeIndex]
    if (!tree) return
    ;[...digits].forEach((digit, i) => {
      const def = tree.talents[i]
      const rank = Number(digit)
      if (!def || !rank) return
      out.push({ tab: treeIndex + 1, tabName: tree.name, name: def.n, tier: def.r + 1, column: def.c + 1, rank, maxRank: def.m, def: def.d })
    })
  })
  return out
}

/** Points per tree, in tree order: "2 / 17 / 32". */
export function talentSummary(classToken: string | undefined, talents: TalentPoint[] | undefined): string {
  const trees = TREES[classToken ?? '']
  const tabs = new Map<number, number>()
  for (const t of talents ?? []) {
    const at = locateTalent(trees, t).index + 1
    tabs.set(at, (tabs.get(at) ?? 0) + t.rank)
  }
  const count = Math.max(trees?.length ?? 0, ...tabs.keys())
  return Array.from({ length: count }, (_, i) => tabs.get(i + 1) ?? 0).join(' / ')
}

// --------------------------------------------------------------------------
// Buffs
// --------------------------------------------------------------------------

export interface ResolvedAura {
  id?: number
  name: string
  effects: string[]
  /** observed: amount seen on a live character, not from the game files. */
  source: 'game' | 'observed' | 'none'
  raw?: AuraEffect[]
}

export function resolveAuras(auras: AuraInfo[] | undefined): ResolvedAura[] {
  return (auras ?? []).map((aura) => {
    const key = String(aura.id ?? '')
    const observed = OBSERVED_AURAS[key]
    const known = observed ?? AURAS[key]
    return {
      id: aura.id,
      name: aura.name ?? known?.[0] ?? `Spell ${key}`,
      effects: (known?.[1] ?? []).map(([kind, stat, amount]) => describeEffect(kind, stat, amount)),
      source: observed ? 'observed' : known ? 'game' : 'none',
      raw: known?.[1],
    }
  })
}

export function auraModifiers(resolved: ResolvedAura[], disabled: readonly number[] = []): Modifiers {
  const out = emptyModifiers()
  for (const aura of resolved) {
    if (aura.id !== undefined && disabled.includes(aura.id)) continue
    for (const [kind, stat, amount] of aura.raw ?? []) add(out, kind, stat, amount)
  }
  return out
}
