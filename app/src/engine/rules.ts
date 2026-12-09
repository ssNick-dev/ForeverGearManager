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
    note: '140 above the base 300. Three community sources agree.',
  },
  /** Defense a character has before gear: skill rises 5 per level when kept maxed. */
  baseDefensePerLevel: {
    value: 5,
    confidence: 'medium',
    note: 'Original WoW rule, consistent with the base of 300 at level 60. Assumes the skill is maxed. Talents are not included.',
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
    confidence: 'medium',
    note: 'Raised from 10 in the December 1, 2026 hotfix, per community reports.',
  },
} as const satisfies Record<string, Rule | string | number>
