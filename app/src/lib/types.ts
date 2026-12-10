export type Location = 'equipped' | 'bags' | 'bank'

export const LOCATIONS: Location[] = ['equipped', 'bags', 'bank']

export const LOCATION_LABEL: Record<Location, string> = {
  equipped: 'Equipped',
  bags: 'Bags',
  bank: 'Bank',
}

/** Where an item's stat numbers came from. */
export type StatSource = 'game' | 'tooltip' | 'none'

export interface ItemInstance {
  uid: string
  itemId: number
  link?: string
  name: string
  quality: number
  ilvl?: number
  minLevel?: number
  equipLoc?: string
  /** Display slot such as "Head", or null for things that cannot be worn. */
  slot: string | null
  classID?: number
  subclassID?: number
  iconId?: number
  count: number
  location: Location
  stats: Record<string, number>
  /** What the item's enchant adds, from the tooltip. Not part of stats. */
  enchantStats?: Record<string, number>
  statSource: StatSource
  tip?: string[]
}

export interface Character {
  key: string
  /** First name. WoW Forever characters have a first and a last name and no realm. */
  name: string
  lastName?: string
  realm?: string
  guild?: string
  class?: string
  className?: string
  race?: string
  raceName?: string
  level?: number
  faction?: string
}

/** Points in one talent, as the game's talent frame reports them. */
export interface TalentPoint {
  /** Tree number from 1, or 0 when the game named the talent by definition id only. */
  tab: number
  /** TraitDefinition id, as WoW Forever's trait system reports the talent. */
  def?: number
  spellId?: number
  tabName?: string
  index?: number
  name: string
  /** Row and column in the tree, from 1. */
  tier?: number
  column?: number
  rank: number
  maxRank?: number
}

/** A buff that was on the character at export. */
export interface AuraInfo {
  id?: number
  name?: string
  stacks?: number
  points?: number[]
}

export interface AddonMeta {
  gameVersion?: string
  build?: string
  interface?: number
  projectId?: number
  api?: Record<string, boolean>
  bagIndex?: Record<string, number>
  bagSlots?: Record<string, number>
  bankBagIds?: number[]
  bankOpen?: boolean
  constants?: Record<string, number>
}

export interface Snapshot {
  uid: string
  character: Character
  sheet: Record<string, unknown>
  items: ItemInstance[]
  /** Absent when the export predates talents (addon before 0.1.4) or the client could not read them. */
  talents?: TalentPoint[]
  /** Buffs active at export; absent before addon 0.1.4. */
  auras?: AuraInfo[]
  /** Unix seconds, from the game client. */
  exportedAt: number
  /** Unix seconds of the last bank visit, absent if the bank was never scanned. */
  bankScannedAt?: number
  /** Milliseconds, from the browser. */
  importedAt: number
  /** Items whose data the game had not finished loading at export time. */
  pending: number
  addonVersion?: string
  meta?: AddonMeta
}
