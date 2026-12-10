// Builds the request the WoWSims Forever simulator takes (a RaidSimRequest in
// protobuf JSON) for one gear set of the imported character, and reads its
// answer. The simulator is WoWSims' own Go code compiled to WebAssembly; this
// file only describes the character to it.
//
// What comes from the player: race, class, the set's items and enchants, the
// Talents tab and the Buffs tab. Everything else (the fight, the target, the
// rotation, the healing a tank receives, the debuffs on the boss) is what
// WoWSims' own site starts with, read from its source into
// data/simDefaults.json. Nothing here states a number of its own.

import buffData from '../data/buffs.json'
import simDefaults from '../data/simDefaults.json'
import { enchantIdOf } from '../lib/stats'
import type { ItemInstance, Snapshot } from '../lib/types'
import { SET_SLOTS, itemsByUid, type GearSet } from './sets'

export interface SimSetup {
  id: string
  label: string
  class: string
  /** The Player message's spec field, such as protectionWarrior. */
  spec: string
  tank: boolean
  options: unknown
  rotation: unknown
  debuffs: Record<string, unknown>
  player: Record<string, unknown>
}

/** The slice of WoWSims' database the simulator needs, as public/sim/simdb.json holds it. */
export interface SimDb {
  source: string
  items: Record<string, Record<string, unknown>>
  enchants: { effectId: number }[]
  consumables: { id: number; effectIds?: number[] }[]
  spellEffects: { id: number }[]
  itemEffectRandPropPoints: { ilvl: number }[]
  randomSuffixes: { id: number }[]
}

interface Defaults {
  source: string
  apiVersion: number
  iterations: number
  encounter: Record<string, unknown>
  setups: SimSetup[]
  consumableTypes: Record<string, string>
  races: Record<string, number>
  classes: Record<string, number>
}

const DEFAULTS = simDefaults as unknown as Defaults
type BuffRow = { id: number; n: string; item?: number; s?: [string, string, boolean | number] }
const BUFF_ROWS = new Map<number, BuffRow>(
  (buffData as unknown as { groups: { items: BuffRow[] }[] }).groups.flatMap((g) => g.items.map((row) => [row.id, row] as const)),
)

const GREATER = new Map([...BUFF_ROWS.values()].filter((row) => row.n.startsWith('Greater ')).map((row) => [row.n, row] as const))

export const SIM_SOURCE = DEFAULTS.source
/** Level of the boss WoWSims' default fight is against. */
export const SIM_TARGET_LEVEL = Number((DEFAULTS.encounter.targets as { level: number }[])[0].level)
/** The number of fights WoWSims' own site runs for one result. */
export const SITE_ITERATIONS = DEFAULTS.iterations

const compact = (text: string | undefined) => (text ?? '').toLowerCase().replace(/[^a-z]/g, '')

function enumValue(table: Record<string, number>, prefix: string, ...names: (string | undefined)[]): number | undefined {
  for (const name of names) {
    if (!name) continue
    const hit = Object.entries(table).find(([key]) => compact(key) === compact(prefix + name))
    if (hit) return hit[1]
  }
  return undefined
}

/** The simulation setups WoWSims has for the character's class; empty when it has none here. */
export function simSetups(snapshot: Snapshot): SimSetup[] {
  const cls = compact(snapshot.character.class)
  return DEFAULTS.setups.filter((s) => s.class === cls)
}

export interface SimRequestInput {
  snapshot: Snapshot
  set: GearSet
  setup: SimSetup
  /** WoWSims talent string, as the Talents tab stores it. */
  talents: string
  /** Spell ids from the Buffs tab. */
  buffs: readonly number[]
  db: SimDb
  iterations: number
  seed: number
}

export interface SimRequest {
  request: Record<string, unknown>
  /** What could not be handed to the simulator, in the player's words. */
  notes: string[]
}

const CONSUMABLE_FIELD: Record<string, 'flaskId' | 'foodId' | 'elixirIds' | 'extraIds'> = {
  ConsumableTypeFlask: 'flaskId',
  ConsumableTypeFood: 'foodId',
  ConsumableTypeElixir: 'elixirIds',
}

/** Field 7 of an item link: the random suffix ("of the Bear"), when the item has one. */
function suffixIdOf(link: string | undefined): number | undefined {
  const id = Number(link?.match(/item:[-\d:]*/)?.[0].split(':')[7])
  return id > 0 ? id : undefined
}

export function buildSimRequest(input: SimRequestInput): SimRequest {
  const { snapshot, set, setup, db } = input
  const notes: string[] = []
  const byUid = itemsByUid(snapshot.items)
  const character = snapshot.character

  const race = enumValue(DEFAULTS.races, 'Race', character.race, character.raceName)
  const cls = enumValue(DEFAULTS.classes, 'Class', character.class, character.className)
  if (race === undefined) throw new Error(`WoWSims has no race called ${character.raceName ?? character.race ?? 'unknown'}.`)
  if (cls === undefined) throw new Error(`WoWSims has no class called ${character.className ?? character.class ?? 'unknown'}.`)

  // Gear: one entry per slot, in the simulator's slot order (the same as SET_SLOTS).
  const dbItems = new Map<number, Record<string, unknown>>()
  const dbEnchants = new Map<number, unknown[]>()
  const dbSuffixes = new Map<number, unknown>()
  const ilvls = new Set<number>()
  const items = SET_SLOTS.map((slot) => {
    const worn: ItemInstance | undefined = set[slot.id] ? byUid.get(set[slot.id]!) : undefined
    if (!worn) return {}
    const row = db.items[String(worn.itemId)]
    if (!row) {
      notes.push(`${worn.name} is not in the WoWSims database, so the simulation leaves that slot empty.`)
      return {}
    }
    dbItems.set(worn.itemId, row)
    for (const option of Object.values((row.scalingOptions ?? {}) as Record<string, { ilvl?: number }>)) {
      if (option.ilvl) ilvls.add(option.ilvl)
    }
    const spec: Record<string, number> = { id: worn.itemId }
    const enchant = enchantIdOf(worn.link)
    if (enchant !== undefined) {
      const rows = db.enchants.filter((e) => e.effectId === enchant)
      if (rows.length) {
        spec.enchant = enchant
        dbEnchants.set(enchant, rows)
      } else {
        notes.push(`The enchant on ${worn.name} is not in the WoWSims database and is not simulated.`)
      }
    }
    const suffix = suffixIdOf(worn.link)
    if (suffix !== undefined) {
      const suffixRow = db.randomSuffixes.find((s) => s.id === suffix)
      if (suffixRow) {
        spec.randomSuffix = suffix
        dbSuffixes.set(suffix, suffixRow)
      } else {
        notes.push(`The random stats on ${worn.name} are not in the WoWSims database and are not simulated.`)
      }
    }
    return spec
  })

  // Buffs tab: each buff sets one field of the raid, party or individual buffs;
  // each consumable goes in by its item id.
  const buffs: Record<'raid' | 'party' | 'individual', Record<string, boolean | number>> = { raid: {}, party: {}, individual: {} }
  const consumables: { flaskId?: number; foodId?: number; elixirIds: number[]; extraIds: number[] } = { elixirIds: [], extraIds: [] }
  const unsimulated: string[] = []
  for (const id of input.buffs) {
    const row = BUFF_ROWS.get(id)
    if (row?.s) {
      const [scope, field, value] = row.s
      buffs[scope as 'raid' | 'party' | 'individual'][field] = value
    } else if (row?.item !== undefined) {
      const field = CONSUMABLE_FIELD[DEFAULTS.consumableTypes[String(row.item)]] ?? 'extraIds'
      if (field === 'flaskId' || field === 'foodId') consumables[field] = row.item
      else consumables[field].push(row.item)
    } else {
      // A buff seen on the character that the catalogue only lists in its raid form:
      // "Blessing of Kings" is WoWSims' "Greater Blessing of Kings" setting.
      const aura = snapshot.auras?.find((a) => a.id === id)
      const greater = aura?.name ? GREATER.get(`Greater ${aura.name}`) : undefined
      if (greater?.s) buffs[greater.s[0] as 'raid' | 'party' | 'individual'][greater.s[1]] = greater.s[2]
      else unsimulated.push(aura?.name ?? `spell ${id}`)
    }
  }
  if (unsimulated.length) {
    notes.push(`Not simulated, because WoWSims has no setting for ${unsimulated.length === 1 ? 'it' : 'them'}: ${unsimulated.join(', ')}.`)
  }
  const consumableIds = [consumables.flaskId, consumables.foodId, ...consumables.elixirIds, ...consumables.extraIds].filter(
    (id): id is number => id !== undefined,
  )
  const dbConsumables = db.consumables.filter((c) => consumableIds.includes(c.id))
  const effectIds = new Set(dbConsumables.flatMap((c) => c.effectIds ?? []))

  const player: Record<string, unknown> = {
    apiVersion: DEFAULTS.apiVersion,
    name: 'Player',
    race,
    class: cls,
    equipment: { items },
    consumables,
    buffs: buffs.individual,
    talentsString: input.talents,
    rotation: setup.rotation,
    [setup.spec]: { options: setup.options },
    ...setup.player,
    database: {
      items: [...dbItems.values()],
      enchants: [...dbEnchants.values()].flat(),
      randomSuffixes: [...dbSuffixes.values()],
      itemEffectRandPropPoints: db.itemEffectRandPropPoints.filter((row) => ilvls.has(row.ilvl)),
      consumables: dbConsumables,
      spellEffects: db.spellEffects.filter((effect) => effectIds.has(effect.id)),
    },
  }

  const request = {
    raid: {
      // The player alone in the first of five parties, as WoWSims' individual simulator sends it.
      parties: [{ players: [player], buffs: buffs.party }, {}, {}, {}, {}],
      buffs: buffs.raid,
      debuffs: setup.debuffs,
      tanks: setup.tank ? [{ type: 'Player', index: 0 }] : [],
    },
    encounter: { ...DEFAULTS.encounter, apiVersion: DEFAULTS.apiVersion },
    simOptions: { iterations: input.iterations, randomSeed: String(input.seed) },
    type: 'SimTypeIndividual',
  }
  return { request, notes }
}

export interface Metric {
  avg: number
  stdev: number
}

/** What one simulated gear set came to, each number an average over the fights. */
export interface SimOutcome {
  /** Damage per second. */
  dps: Metric
  /** Threat per second. */
  tps: Metric
  /** Damage taken per second. */
  dtps: Metric
  /** Share of fights the character died in, 0 to 100. */
  deathChance: number
  iterations: number
}

/** Reads the player's result out of a RaidSimResult (protobuf JSON). */
export function readSimResult(result: Record<string, any>, iterations: number): SimOutcome {
  const message = result?.error?.message
  if (message) throw new Error(String(message))
  const player = result?.raidMetrics?.parties?.[0]?.players?.[0]
  if (!player) throw new Error('The simulator returned no result for the player.')
  const metric = (m: any): Metric => ({ avg: Number(m?.avg ?? 0), stdev: Number(m?.stdev ?? 0) })
  return {
    dps: metric(player.dps),
    tps: metric(player.threat),
    dtps: metric(player.dtps),
    deathChance: Number(player.chanceOfDeath ?? 0) * 100,
    iterations,
  }
}

export type RankBy = 'dps' | 'tps' | 'dtps' | 'deathChance'

export const RANKINGS: { id: RankBy; label: string; lowerIsBetter: boolean }[] = [
  { id: 'tps', label: 'Threat per second', lowerIsBetter: false },
  { id: 'dps', label: 'Damage per second', lowerIsBetter: false },
  { id: 'dtps', label: 'Damage taken per second (lowest first)', lowerIsBetter: true },
  { id: 'deathChance', label: 'Chance of death (lowest first)', lowerIsBetter: true },
]

export function rankValue(outcome: SimOutcome, by: RankBy): number {
  return by === 'deathChance' ? outcome.deathChance : outcome[by].avg
}

/** Half the width of the 95% range of an average: 1.96 standard errors. */
export function margin(metric: Metric, iterations: number): number {
  return iterations > 0 ? (1.96 * metric.stdev) / Math.sqrt(iterations) : 0
}
