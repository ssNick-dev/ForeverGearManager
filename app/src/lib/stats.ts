import enchantData from '../data/enchants.json'
// Stat names and the two ways stats reach the app: the game's item-stats
// call (keys like ITEM_MOD_STAMINA_SHORT) and, as a fallback, tooltip text.

export interface StatDef {
  key: string
  label: string
  short: string
}

export const STATS: StatDef[] = [
  { key: 'health', label: 'Health', short: 'HP' },
  { key: 'armor', label: 'Armor', short: 'Arm' },
  { key: 'stamina', label: 'Stamina', short: 'Sta' },
  { key: 'strength', label: 'Strength', short: 'Str' },
  { key: 'agility', label: 'Agility', short: 'Agi' },
  { key: 'defense', label: 'Defense', short: 'Def' },
  { key: 'hit', label: 'Hit', short: 'Hit' },
  { key: 'expertise', label: 'Expertise', short: 'Exp' },
  { key: 'dodge', label: 'Dodge', short: 'Dod' },
  { key: 'parry', label: 'Parry', short: 'Par' },
  { key: 'block', label: 'Block', short: 'Blk' },
  { key: 'blockValue', label: 'Block Value', short: 'BV' },
  { key: 'crit', label: 'Critical Strike', short: 'Crit' },
  { key: 'attackPower', label: 'Attack Power', short: 'AP' },
  { key: 'dps', label: 'Damage per Second', short: 'DPS' },
  { key: 'intellect', label: 'Intellect', short: 'Int' },
  { key: 'spirit', label: 'Spirit', short: 'Spi' },
]

const STAT_BY_KEY = new Map(STATS.map((s) => [s.key, s]))

const GAME_KEYS: Record<string, string> = {
  RESISTANCE0_NAME: 'armor',
  ITEM_MOD_STAMINA_SHORT: 'stamina',
  ITEM_MOD_STRENGTH_SHORT: 'strength',
  ITEM_MOD_AGILITY_SHORT: 'agility',
  ITEM_MOD_INTELLECT_SHORT: 'intellect',
  ITEM_MOD_SPIRIT_SHORT: 'spirit',
  ITEM_MOD_DEFENSE_SKILL_RATING_SHORT: 'defense',
  ITEM_MOD_HIT_RATING_SHORT: 'hit',
  ITEM_MOD_HIT_MELEE_RATING_SHORT: 'hit',
  ITEM_MOD_EXPERTISE_RATING_SHORT: 'expertise',
  ITEM_MOD_DODGE_RATING_SHORT: 'dodge',
  ITEM_MOD_PARRY_RATING_SHORT: 'parry',
  ITEM_MOD_BLOCK_RATING_SHORT: 'block',
  ITEM_MOD_BLOCK_VALUE_SHORT: 'blockValue',
  ITEM_MOD_CRIT_RATING_SHORT: 'crit',
  ITEM_MOD_CRIT_MELEE_RATING_SHORT: 'crit',
  ITEM_MOD_ATTACK_POWER_SHORT: 'attackPower',
  ITEM_MOD_DAMAGE_PER_SECOND_SHORT: 'dps',
}

/**
 * Converts the game's stat table to the app's keys. Keys the app does not
 * know yet are kept under their game name so nothing is silently dropped.
 */
export function fromGameStats(raw: Record<string, number> | undefined): Record<string, number> {
  const out: Record<string, number> = {}
  if (!raw) return out
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== 'number' || value === 0) continue
    const mapped = GAME_KEYS[key] ?? key
    out[mapped] = round((out[mapped] ?? 0) + value)
  }
  return out
}

// Gear shows these stats as a percent in its tooltip, but the game counts
// them as ratings. Tooltip values are converted so both sources agree.
const RATING_PER_PERCENT = { hit: 10, crit: 14, expertise: 10, dodge: 12, parry: 15, block: 5 } as const

const TOOLTIP_PATTERNS: [RegExp, string][] = [
  [/^\+?(\d+) Armor$/i, 'armor'],
  [/^\+(\d+) Stamina$/i, 'stamina'],
  [/^\+(\d+) Strength$/i, 'strength'],
  [/^\+(\d+) Agility$/i, 'agility'],
  [/^\+(\d+) Intellect$/i, 'intellect'],
  [/^\+(\d+) Spirit$/i, 'spirit'],
  [/^(\d+) Block$/i, 'blockValue'],
  [/^\(([\d.]+) damage per second\)$/i, 'dps'],
  [/Increased Defense \+(\d+)/i, 'defense'],
  [/Improves your chance to hit by ([\d.]+)%/i, 'hit'],
  [/Reduces chance to be Dodged or Parried by ([\d.]+)%/i, 'expertise'],
  [/Increases your chance to dodge an attack by ([\d.]+)%/i, 'dodge'],
  [/Increases your chance to parry an attack by ([\d.]+)%/i, 'parry'],
  [/Increases your chance to block attacks with a shield by ([\d.]+)%/i, 'block'],
  [/Increases the block value of your shield by (\d+)/i, 'blockValue'],
  [/Improves your chance to get a critical strike (?:with melee and ranged attacks )?by ([\d.]+)%/i, 'crit'],
  // Anchored so "+78 Attack Power against Undead" is not counted as plain attack power.
  [/^\+(\d+) Attack Power$/i, 'attackPower'],
]

/** Reads stats out of tooltip text. Set bonus lines are skipped. */
export function fromTooltip(lines: string[] | undefined): Record<string, number> {
  const out: Record<string, number> = {}
  if (!lines) return out
  for (const line of lines) {
    if (/^\s*(\(\d+\)\s*)?Set:/i.test(line)) continue
    if (/^Enchanted:/i.test(line)) continue
    // A tab separates the left and right halves of a tooltip row.
    for (const part of line.split('\t')) {
      const text = part.replace(/^Equip:\s*/i, '').replace(/\.$/, '').trim()
      for (const [pattern, key] of TOOLTIP_PATTERNS) {
        const match = text.match(pattern)
        if (match) {
          const perPercent = RATING_PER_PERCENT[key as keyof typeof RATING_PER_PERCENT] ?? 1
          out[key] = round((out[key] ?? 0) + Number(match[1]) * perPercent)
          break
        }
      }
    }
  }
  return out
}

/**
 * Stats the game's item-stats call leaves out but the tooltip shows. On
 * build 71346 that is a shield's block value ("38 Block").
 */
export function tooltipOnly(lines: string[] | undefined): Record<string, number> {
  const { blockValue } = fromTooltip(lines)
  return blockValue ? { blockValue } : {}
}

// Enchant names the game shows as "Enchanted: Stamina +5 and Armor +40".
// Names are as on build 71346; cross-checked against the WoWSims Forever
// enchant table (assets/database/db.json, commit b228273) by effect id.
const ENCHANT_NAMES: Record<string, string[]> = {
  'all stats': ['strength', 'agility', 'stamina', 'intellect', 'spirit'],
  stamina: ['stamina'],
  strength: ['strength'],
  agility: ['agility'],
  intellect: ['intellect'],
  spirit: ['spirit'],
  armor: ['armor'],
  'attack power': ['attackPower'],
  defense: ['defense'],
  'block value': ['blockValue'],
  block: ['blockValue'],
  health: ['health'],
}

/**
 * Stats an enchant adds, read from the tooltip's "Enchanted:" line. The
 * game's item-stats call leaves enchants out, and the character sheet counts
 * them. Proc enchants (Crusader, Thorium Spike) add no stats.
 */
export function fromEnchant(lines: string[] | undefined): Record<string, number> {
  const out: Record<string, number> = {}
  for (const line of lines ?? []) {
    const match = line.match(/^Enchanted:\s*(.+)$/i)
    if (!match) continue
    for (const part of match[1].split(/\s+and\s+|,\s*/i)) {
      const m = part.trim().match(/^\+?(\d+)\s+(.+)$/) ?? part.trim().match(/^(.+?)\s+\+(\d+)$/)
      if (!m) continue
      const [amount, name] = /^\d/.test(m[1]) ? [Number(m[1]), m[2]] : [Number(m[2]), m[1]]
      for (const key of ENCHANT_NAMES[name.toLowerCase().trim()] ?? []) out[key] = (out[key] ?? 0) + amount
    }
  }
  return out
}

const ENCHANTS = enchantData as unknown as Record<string, [string, Record<string, number>]>

/** The enchant effect id in an item link ("item:226872:928:..." is 928), if any. */
export function enchantIdOf(link: string | undefined): number | undefined {
  const id = Number(link?.match(/item:[-\d:]*/)?.[0].split(':')[2])
  return id > 0 ? id : undefined
}

/** An enchant's name and stats from the item database, by effect id. */
export function enchantFromDb(id: number | undefined): { name: string; stats: Record<string, number> } | undefined {
  const row = id === undefined ? undefined : ENCHANTS[String(id)]
  return row ? { name: row[0], stats: row[1] } : undefined
}

/**
 * What an item's enchant adds. The database entry for the enchant id in the
 * link is used when there is one: it does not depend on tooltip wording or
 * the game's language. The tooltip line is the fallback.
 */
export function enchantStats(link: string | undefined, tip: string[] | undefined): Record<string, number> {
  return enchantFromDb(enchantIdOf(link))?.stats ?? fromEnchant(tip)
}

export function statLabel(key: string): string {
  const known = STAT_BY_KEY.get(key)
  if (known) return known.label
  return key
    .replace(/^ITEM_MOD_/, '')
    .replace(/_SHORT$/, '')
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase())
}

export function statShort(key: string): string {
  return STAT_BY_KEY.get(key)?.short ?? statLabel(key)
}

/** Known stats first in display order, then any unknown ones by name. */
export function orderStatKeys(keys: Iterable<string>): string[] {
  const order = new Map(STATS.map((s, i) => [s.key, i]))
  return [...new Set(keys)].sort((a, b) => {
    const ia = order.get(a)
    const ib = order.get(b)
    if (ia !== undefined && ib !== undefined) return ia - ib
    if (ia !== undefined) return -1
    if (ib !== undefined) return 1
    return a.localeCompare(b)
  })
}

function round(n: number): number {
  return Math.round(n * 100) / 100
}

const SLOT_BY_EQUIP_LOC: Record<string, string> = {
  INVTYPE_HEAD: 'Head',
  INVTYPE_NECK: 'Neck',
  INVTYPE_SHOULDER: 'Shoulder',
  INVTYPE_CLOAK: 'Back',
  INVTYPE_CHEST: 'Chest',
  INVTYPE_ROBE: 'Chest',
  INVTYPE_BODY: 'Shirt',
  INVTYPE_TABARD: 'Tabard',
  INVTYPE_WRIST: 'Wrist',
  INVTYPE_HAND: 'Hands',
  INVTYPE_WAIST: 'Waist',
  INVTYPE_LEGS: 'Legs',
  INVTYPE_FEET: 'Feet',
  INVTYPE_FINGER: 'Finger',
  INVTYPE_TRINKET: 'Trinket',
  INVTYPE_WEAPON: 'One-Hand',
  INVTYPE_WEAPONMAINHAND: 'Main Hand',
  INVTYPE_WEAPONOFFHAND: 'Off Hand',
  INVTYPE_HOLDABLE: 'Off Hand',
  INVTYPE_SHIELD: 'Shield',
  INVTYPE_2HWEAPON: 'Two-Hand',
  INVTYPE_RANGED: 'Ranged',
  INVTYPE_RANGEDRIGHT: 'Ranged',
  INVTYPE_THROWN: 'Ranged',
  INVTYPE_RELIC: 'Relic',
  INVTYPE_AMMO: 'Ammo',
}

export const SLOT_ORDER = [
  'Head', 'Neck', 'Shoulder', 'Back', 'Chest', 'Wrist', 'Hands', 'Waist', 'Legs', 'Feet',
  'Finger', 'Trinket', 'Main Hand', 'One-Hand', 'Two-Hand', 'Off Hand', 'Shield', 'Ranged',
  'Relic', 'Ammo', 'Shirt', 'Tabard',
]

export function slotFor(equipLoc: string | undefined): string | null {
  if (!equipLoc) return null
  return SLOT_BY_EQUIP_LOC[equipLoc] ?? null
}

export const QUALITY_NAMES = ['Poor', 'Common', 'Uncommon', 'Rare', 'Epic', 'Legendary', 'Artifact', 'Heirloom']
