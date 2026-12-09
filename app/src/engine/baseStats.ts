// Level 60 base stats and stat conversions for WoW Forever.
//
// Taken from the WoWSims Forever project (https://github.com/wowsims/forever,
// MIT licence, commit b228273, files sim/core/base_stats.go,
// base_stats_auto_gen.go, constants.go and character.go). Their notes say
// the game files carry no base attribute table, so the class rows come from
// measured level 60 character sheets. No such data exists for other levels.

export const TABLE_LEVEL = 60

type Primary = 'strength' | 'agility' | 'stamina' | 'intellect' | 'spirit'
export const PRIMARIES: Primary[] = ['strength', 'agility', 'stamina', 'intellect', 'spirit']

interface ClassRow extends Record<Primary, number> {
  health: number
  attackPower: number
  /** Critical strike percent per point of Agility. */
  critPerAgility: number
  /** Physical critical strike percent before Agility. */
  baseCrit: number
  /** Dodge percent before Agility. */
  baseDodge: number
  /** Attack Power per point of Strength, where WoWSims models it. */
  apPerStrength?: number
  canParry: boolean
  canBlock: boolean
}

// Keys are the class tokens the game reports (UnitClass).
export const CLASS_BASE: Record<string, ClassRow> = {
  WARRIOR: { health: 1689, agility: 80, strength: 120, intellect: 30, spirit: 45, stamina: 110, attackPower: 160, critPerAgility: 0.05, baseCrit: 0, baseDodge: 0, apPerStrength: 2, canParry: true, canBlock: true },
  PALADIN: { health: 1381, agility: 65, strength: 105, intellect: 70, spirit: 75, stamina: 100, attackPower: 160, critPerAgility: 0.0506, baseCrit: 0.7, baseDodge: 0.7, apPerStrength: 2, canParry: true, canBlock: true },
  HUNTER: { health: 1467, agility: 125, strength: 55, intellect: 65, spirit: 70, stamina: 90, attackPower: 100, critPerAgility: 0.0189, baseCrit: 0, baseDodge: 0, canParry: true, canBlock: false },
  ROGUE: { health: 1523, agility: 130, strength: 80, intellect: 35, spirit: 50, stamina: 75, attackPower: 100, critPerAgility: 0.0345, baseCrit: 0, baseDodge: 0, canParry: true, canBlock: false },
  PRIEST: { health: 1397, agility: 40, strength: 35, intellect: 120, spirit: 125, stamina: 50, attackPower: -10, critPerAgility: 0.05, baseCrit: 3, baseDodge: 3, canParry: false, canBlock: false },
  SHAMAN: { health: 1280, agility: 52, strength: 88, intellect: 87, spirit: 100, stamina: 95, attackPower: 100, critPerAgility: 0.0508, baseCrit: 1.7, baseDodge: 1.7, canParry: false, canBlock: true },
  MAGE: { health: 1370, agility: 35, strength: 30, intellect: 125, spirit: 120, stamina: 45, attackPower: -10, critPerAgility: 0.0514, baseCrit: 3.2, baseDodge: 3.2, canParry: false, canBlock: false },
  WARLOCK: { health: 1414, agility: 50, strength: 45, intellect: 110, spirit: 115, stamina: 65, attackPower: -10, critPerAgility: 0.05, baseCrit: 2, baseDodge: 2, canParry: false, canBlock: false },
  DRUID: { health: 1483, agility: 60, strength: 65, intellect: 100, spirit: 110, stamina: 70, attackPower: -20, critPerAgility: 0.05, baseCrit: 0.9, baseDodge: 0.9, canParry: false, canBlock: false },
}

/** Rogues and hunters get twice the dodge per Agility that they get crit. */
export function dodgePerAgility(classToken: string): number {
  const row = CLASS_BASE[classToken]
  if (!row) return 0
  return classToken === 'ROGUE' || classToken === 'HUNTER' ? 2 * row.critPerAgility : row.critPerAgility
}

// Offsets every class of a race gets. Keys are lower-cased race tokens with
// spaces removed (UnitRace); Undead is "Scourge" in the game's own naming.
export const RACE_OFFSETS: Record<string, Partial<Record<Primary, number>>> = {
  human: {},
  orc: { agility: -3, strength: 3, intellect: -3, spirit: 3, stamina: 2 },
  dwarf: { agility: -4, strength: 2, intellect: -1, spirit: -1, stamina: 3 },
  nightelf: { agility: 5, strength: -3, stamina: -1 },
  scourge: { agility: -2, strength: -1, intellect: -2, spirit: 5, stamina: 1 },
  undead: { agility: -2, strength: -1, intellect: -2, spirit: 5, stamina: 1 },
  tauren: { agility: -5, strength: 5, intellect: -5, spirit: 2, stamina: 2 },
  gnome: { agility: 3, strength: -5, intellect: 3, stamina: -1 },
  troll: { agility: 2, strength: 1, intellect: -4, spirit: 1, stamina: 1 },
  highorderskyborne: { agility: 4, strength: -3, intellect: 4, spirit: -3, stamina: -1 },
  windshaperskyborne: { agility: 3, strength: -4, intellect: -1, spirit: 3 },
}

/** Race offsets, or undefined when the race is not recognised. */
export function raceOffsets(race: string | undefined, raceName?: string): Partial<Record<Primary, number>> | undefined {
  for (const candidate of [race, raceName]) {
    const key = (candidate ?? '').toLowerCase().replace(/[^a-z]/g, '')
    if (key in RACE_OFFSETS) return RACE_OFFSETS[key]
    // The game's tokens for the two Skyborne variants are not confirmed.
    if (key.includes('skyborne') || key.includes('windshaper') || key.includes('highorder')) {
      if (key.includes('windshaper')) return RACE_OFFSETS.windshaperskyborne
      if (key.includes('high')) return RACE_OFFSETS.highorderskyborne
    }
  }
  return undefined
}

/**
 * Racial bonuses that show on the character sheet (WoWSims racials.go).
 * Keys as in RACE_OFFSETS.
 */
export function racialBonuses(race: string | undefined): { crit: number; dodge: number; spiritMultiplier: number } {
  const key = (race ?? '').toLowerCase().replace(/[^a-z]/g, '')
  return {
    crit: key === 'human' ? 1 : 0,
    dodge: key === 'nightelf' ? 1 : 0,
    spiritMultiplier: key === 'human' ? 1.1 : 1,
  }
}

/** Rating needed for one percent (or one Defense point) at level 60. */
export const RATING_PER = {
  hit: 10,
  crit: 14,
  expertise: 10,
  dodge: 12,
  parry: 15,
  block: 5,
  defense: 1,
} as const

export const CONVERSIONS = {
  // Live game, build 71346: the sheet shows Defense 314 / 300 at level 60.
  baseDefense: 300,
  /** Percent of miss, dodge, parry, block and crit taken per Defense point. */
  avoidancePerDefense: 0.04,
  /** Health per Stamina beyond the first 20 points, which give 1 each. */
  healthPerStamina: 15,
  armorPerAgility: 2,
  /** Base parry and block for classes that can do them. */
  baseParry: 5,
  baseBlock: 5,
  blockValuePerStrength: 0.05,
} as const
