// Turns a character and a gear set into a WoWSims Forever sim request
// (RaidSimRequest, as protojson). The request is laid out the way WoWSims'
// own site sends an individual sim (cmd/wowsimcli/cmd/sim_request.go
// individualSimRequest): the player alone in the first of five parties, with
// the buffs, the spec's default debuffs and the site's default fight.
//
// Nothing here states a number of its own. The fight, the spec's options and
// debuffs, the healing model and the rotation come from data/simDefaults.json
// (scripts/gen_sim_data.py); where each buff goes comes from data/buffs.json
// (scripts/gen_game_data.py). Both are read out of the WoWSims checkout.

import buffData from '../data/buffs.json'
import simDefaults from '../data/simDefaults.json'
import { buffCounts, buffName, type BuffChoice, type BuffGroup } from '../engine/buffPlan'
import { SET_SLOTS, type GearSet } from '../engine/sets'
import { pointsFromTalents, pointsToString } from '../engine/talentPlan'
import type { ItemInstance, Snapshot } from '../lib/types'

type Json = Record<string, unknown>

interface SpecDefaults {
  protoField: string
  tank: boolean
  options: Json
  distanceFromTarget: number
  debuffs: Json
  reactionTimeMs?: number
  reactionTimeMaxMs?: number
  healingModel?: Json
}

interface PresetDefaults {
  spec: string
  rotationName: string
  rotationFile: string
  rotation: Json
}

const DEFAULTS = simDefaults as unknown as {
  source: string
  encounter: Json
  shared: { reactionTimeMs: number; reactionTimeMaxMs: number }
  tank: { inFrontOfTarget: boolean; hpPercentForDefensives: number; burstWindow: number }
  specs: Record<string, SpecDefaults>
  presets: Record<string, Record<string, PresetDefaults>>
}

export const SIM_SOURCE = DEFAULTS.source

type SimBuff = BuffChoice & { s?: [string, string, boolean | number] }
const GROUPS = (buffData as unknown as { groups: (BuffGroup & { items: SimBuff[] })[] }).groups
const BUFF_BY_ID = new Map<number, SimBuff>()
const CONSUMABLE_KIND = new Map<number, { kind: string; item: number }>()
for (const group of GROUPS) {
  for (const choice of group.items) {
    if (choice.item !== undefined) {
      // Foods that give the same buff are listed apart; the first (highest level) stands for the buff.
      if (!CONSUMABLE_KIND.has(choice.id)) CONSUMABLE_KIND.set(choice.id, { kind: group.id, item: choice.item })
    } else if (!BUFF_BY_ID.has(choice.id)) {
      BUFF_BY_ID.set(choice.id, choice)
    }
  }
}
// The single-target buff is the same buff to the sim as the group one WoWSims lists: "Blessing of Kings" is
// "Greater Blessing of Kings". Matched by the game's own spell names, never by guesswork about amounts.
const BUFF_BY_NAME = new Map<string, SimBuff>()
for (const choice of BUFF_BY_ID.values()) {
  BUFF_BY_NAME.set(choice.n, choice)
  if (choice.n.startsWith('Greater ')) BUFF_BY_NAME.set(choice.n.slice('Greater '.length), choice)
}

/** The game's race token (UnitRace) as WoWSims' Race enum. */
const RACES: Record<string, string> = {
  Human: 'RaceHuman', Dwarf: 'RaceDwarf', NightElf: 'RaceNightElf', Gnome: 'RaceGnome',
  Orc: 'RaceOrc', Scourge: 'RaceUndead', Undead: 'RaceUndead', Tauren: 'RaceTauren', Troll: 'RaceTroll',
  BloodElf: 'RaceBloodElf',
}
const CLASSES: Record<string, string> = {
  WARRIOR: 'ClassWarrior', PALADIN: 'ClassPaladin', HUNTER: 'ClassHunter', ROGUE: 'ClassRogue',
  PRIEST: 'ClassPriest', SHAMAN: 'ClassShaman', MAGE: 'ClassMage', WARLOCK: 'ClassWarlock', DRUID: 'ClassDruid',
}

/** Goals the sim can rank by, with the preset ids it has a rotation for. */
export function simPresets(classToken: string | undefined): Record<string, PresetDefaults> {
  return (classToken && DEFAULTS.presets[classToken]) || {}
}

export function canSim(classToken: string | undefined, presetId: string | undefined): boolean {
  return presetId !== undefined && simPresets(classToken)[presetId] !== undefined
}

/** The item fields WoWSims' own exporter reads from a link: id, enchant and random suffix (fields 1, 2 and 7). */
export function itemSpec(item: ItemInstance | undefined): Json {
  if (!item) return {}
  const fields = item.link?.match(/item:[-\d:]*/)?.[0].split(':') ?? []
  const spec: Json = { id: item.itemId }
  const enchant = Number(fields[2])
  if (enchant > 0) spec.enchant = enchant
  const suffix = Number(fields[7])
  if (suffix) spec.randomSuffix = suffix
  return spec
}

export interface SimRequest {
  request: Json
  /** Buffs on the character that the sim does not take, by name. */
  skipped: string[]
}

export interface RequestOptions {
  iterations: number
  seed: number
}

/**
 * The sim request for one set. `snapshot` holds the talents and buffs to use
 * (the planned ones: withPlannedTalents, withPlannedBuffs).
 */
export function buildRequest(
  snapshot: Snapshot,
  set: GearSet,
  byUid: Map<string, ItemInstance>,
  presetId: string,
  options: RequestOptions,
): SimRequest {
  const classToken = snapshot.character.class
  const preset = simPresets(classToken)[presetId]
  if (!classToken || !preset) throw new Error(`No sim settings for ${classToken} ${presetId}`)
  const spec = DEFAULTS.specs[`${classToken}.${preset.spec}`]
  const race = RACES[snapshot.character.race ?? '']
  if (!race) throw new Error(`Unknown race ${snapshot.character.race}`)

  const mainHand = set.mainHand ? byUid.get(set.mainHand) : undefined
  const items = SET_SLOTS.map((slot) =>
    slot.id === 'offHand' && mainHand?.slot === 'Two-Hand' ? {} : itemSpec(set[slot.id] ? byUid.get(set[slot.id]!) : undefined),
  )

  const raidBuffs: Json = {}
  const partyBuffs: Json = {}
  const individualBuffs: Json = {}
  const messages: Record<string, Json> = { raidBuffs, partyBuffs, individualBuffs }
  const consumables: Json = {}
  const elixirIds: number[] = []
  const extraIds: number[] = []
  const skipped: string[] = []
  for (const aura of snapshot.auras ?? []) {
    if (aura.id === undefined) continue
    const consumable = CONSUMABLE_KIND.get(aura.id)
    if (consumable) {
      if (consumable.kind === 'flask') consumables.flaskId = consumable.item
      else if (consumable.kind === 'food') consumables.foodId = consumable.item
      else if (consumable.kind === 'elixir') elixirIds.push(consumable.item)
      else extraIds.push(consumable.item)
      continue
    }
    const name = aura.name ?? buffName(aura.id, snapshot)
    const buff = BUFF_BY_ID.get(aura.id) ?? BUFF_BY_NAME.get(name)
    if (!buff?.s) {
      // Tracking, mounts and the like change nothing, so only buffs with an effect are worth naming.
      if (buffCounts(aura.id)) skipped.push(name)
      continue
    }
    const [message, field, value] = buff.s
    const now = messages[message][field]
    // Two ranks of one buff: the higher one counts.
    messages[message][field] = typeof value === 'number' && typeof now === 'number' ? Math.max(now, value) : value
  }
  if (elixirIds.length) consumables.elixirIds = elixirIds
  if (extraIds.length) consumables.extraIds = extraIds

  const player: Json = {
    name: snapshot.character.name,
    race,
    class: CLASSES[classToken],
    equipment: { items },
    consumables,
    buffs: individualBuffs,
    [spec.protoField]: { options: spec.options },
    talentsString: pointsToString(pointsFromTalents(classToken, snapshot.talents)),
    rotation: preset.rotation,
    reactionTimeMs: spec.reactionTimeMs ?? DEFAULTS.shared.reactionTimeMs,
    reactionTimeMaxMs: spec.reactionTimeMaxMs ?? DEFAULTS.shared.reactionTimeMaxMs,
    distanceFromTarget: spec.distanceFromTarget,
  }
  if (spec.tank) {
    player.inFrontOfTarget = DEFAULTS.tank.inFrontOfTarget
    player.cooldowns = { hpPercentForDefensives: DEFAULTS.tank.hpPercentForDefensives }
    player.healingModel = { burstWindow: DEFAULTS.tank.burstWindow, ...(spec.healingModel ?? {}) }
  } else if (spec.healingModel) {
    player.healingModel = spec.healingModel
  }

  const request = {
    raid: {
      parties: [{ players: [player], buffs: partyBuffs }, {}, {}, {}, {}],
      buffs: raidBuffs,
      debuffs: spec.debuffs,
      tanks: spec.tank ? [{ type: 'Player', index: 0 }] : [],
    },
    encounter: DEFAULTS.encounter,
    simOptions: { iterations: options.iterations, randomSeed: String(options.seed) },
    type: 'SimTypeIndividual',
  }
  return { request, skipped: [...new Set(skipped)] }
}
