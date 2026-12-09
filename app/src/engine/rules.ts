// Game rules for one build of WoW Forever. Blizzard has published no
// formulas, so every value carries where it came from and how far to trust
// it. Nothing outside this file and baseStats.ts should hard-code a game
// number, and src/test/sources.test.ts fails the build when a value here
// has no source or disagrees with the reference data.

export type Confidence = 'high' | 'medium' | 'low'

export interface Rule {
  value: number
  confidence: Confidence
  /** Where the number comes from: a file in WoWSims Forever, or a live-game observation. */
  source: string
  note: string
}

export const RULES = {
  id: 'forever-1.60.1',
  raidBossLevel: 63,
  /** Total Defense at which a level 63 boss can no longer crit a level 60 tank. */
  defenseCritImmunity: {
    value: 440,
    confidence: 'high',
    source: 'WoWSims Forever sim/core/target.go (a level 63 attacker has 5.6% crit) and constants.go (0.04% less per Defense point)',
    note: '5.6 / 0.04 = 140 Defense above the base 300.',
  },
  /** Defense a character has before gear: skill rises 5 per level when kept maxed. */
  baseDefensePerLevel: {
    value: 5,
    confidence: 'medium',
    source: 'Live game, build 71346: a level 60 character sheet shows Defense 314 / 300 with 14 Defense on items',
    note: 'Confirmed at level 60 only (300 / 60). Assumes the skill is maxed. Talents are not included.',
  },
  /** Chance to hit a character has before gear. */
  baseHit: {
    value: 0,
    confidence: 'high',
    source: 'Live game, build 71346: sheet hit of 7.50% equals 75 hit rating / 10 with GetHitModifier 0',
    note: 'No class starts with bonus hit. Racial and talent bonuses are not included.',
  },
  /** Health gained per point of Stamina. */
  healthPerStamina: {
    value: 15,
    confidence: 'high',
    source: 'WoWSims Forever sim/core/character.go HealthPerStamina; live sheet 8204 health at 433 Stamina',
    note: 'The first 20 Stamina give 1 health each.',
  },
} as const satisfies Record<string, Rule | string | number>
