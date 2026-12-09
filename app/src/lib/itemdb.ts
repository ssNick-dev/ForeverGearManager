// The full WoW Forever item list, built from WoWSims Forever's database
// (MIT) by scripts/gen_game_data.py and shipped with the site as one file.
// Loaded on first use, since most screens do not need it.

export type SourceKind = 'drop' | 'quest' | 'vendor' | 'crafted' | 'rep' | 'pvp'

export interface DbItem {
  id: number
  /** Name. */
  n: string
  /** Slot name as lib/stats uses it: "Head", "Two-Hand", "Shield" and so on. */
  s: string
  /** Quality, 2 uncommon to 5 legendary. */
  q: number
  /** Item level. */
  l: number
  /** Stats under the app's keys. Hit, crit and the like are ratings. */
  st: Record<string, number>
  /** Icon name. */
  i?: string
  /** Level needed to equip. */
  r?: number
  /** Armor type: 1 cloth, 2 leather, 3 mail, 4 plate. */
  a?: number
  /** Weapon or ranged type: "Sword", "Bow", "Held" for held-in-off-hand items. */
  w?: string
  /** Weapon speed. */
  sp?: number
  /** Weapon damage range. */
  d?: [number, number]
  /** Classes that can use it; absent means any. */
  c?: string[]
  /** Unique. */
  u?: 1
  /** Item set name. */
  set?: string
  /** Content phase when it is not 1. */
  ph?: number
  /** Comes with a random enchantment on top of the stats listed. */
  sfx?: 1
  /** Has a proc or use effect, which scores do not count. */
  fx?: 1
  /** Faction limit: 1 Alliance, 2 Horde. */
  f?: number
  /** Where it comes from: kind and a readable description. */
  src?: [SourceKind, string][]
}

export interface ItemDb {
  source: string
  items: DbItem[]
}

let pending: Promise<ItemDb> | undefined

export function loadItemDb(): Promise<ItemDb> {
  pending ??= fetch('./itemdb.json')
    .then((response) => {
      if (!response.ok) throw new Error(`Item database: HTTP ${response.status}`)
      return response.json() as Promise<ItemDb>
    })
    .catch((error) => {
      pending = undefined
      throw error
    })
  return pending
}

export function dbIconUrl(icon: string): string {
  return `https://wow.zamimg.com/images/wow/icons/large/${icon}.jpg`
}
