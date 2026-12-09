// Game rules for one build of WoW Forever. Blizzard has published no
// formulas, so every value carries where it came from and how far to trust
// it. Nothing outside this file should hard-code a game number.

export type Confidence = 'high' | 'medium' | 'low'

export interface Rule {
  value: number
  confidence: Confidence
  note: string
}

export const RULES = {
  id: 'forever-1.60.1',
  raidBossLevel: 63,
  /** Total Defense at which a level 63 boss can no longer crit a level 60 tank. */
  defenseCritImmunity: {
    value: 440,
    confidence: 'high',
    note: 'WoWSims Forever sets the Protection Warrior crit immunity cap at 5.6% reduced crit taken (ui/specs/warrior/protection/spec.ts); at 0.04% per Defense that is 140 above the base 300.',
  },
  /** Defense a character has before gear: skill rises 5 per level when kept maxed. */
  baseDefensePerLevel: {
    value: 5,
    confidence: 'medium',
    note: 'Matches the base of 300 at level 60 in WoWSims Forever and on a live level 60 sheet. Below 60 it is the original game rule and has not been checked on a live character.',
  },
  /** Chance to hit a character has before gear. */
  baseHit: {
    value: 0,
    confidence: 'medium',
    note: 'No class starts with bonus hit. Racial and talent bonuses are not included.',
  },
  /** Health gained per point of Stamina. */
  healthPerStamina: {
    value: 15,
    confidence: 'high',
    note: 'WoWSims Forever character.go; reproduces health exactly on a live level 60 sheet (build 71346).',
  },
} as const satisfies Record<string, Rule | string | number>
