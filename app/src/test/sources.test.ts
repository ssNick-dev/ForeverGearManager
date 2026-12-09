import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CLASS_BASE, CONVERSIONS, dodgePerAgility, PRIMARIES, RACE_OFFSETS, racialBonuses, RATING_PER } from '../engine/baseStats'
import { RULES, type Rule } from '../engine/rules'

// Source audit: no number in the engine may be made up. Every constant is
// compared with wowsims-constants.json, which scripts/gen_reference_constants.py
// parses out of the WoWSims Forever source and the game's CombatRatings
// table. A constant with no counterpart there must be listed in
// OBSERVED_IN_GAME with the live observation that backs it.
const ref = JSON.parse(readFileSync(new URL('./fixtures/wowsims-constants.json', import.meta.url), 'utf8'))

/** Constants WoWSims does not state, each backed by a live-game observation covered by a golden test. */
const OBSERVED_IN_GAME: Record<string, string> = {
  'CONVERSIONS.baseDefense': 'Sheet shows Defense 314 / 300 with 14 on items (build 71346); validate.test.ts',
  'race.scourge': 'Same row as undead; the game reports the Undead race token as Scourge',
  'race.human': 'WoWSims lists no offsets for Human: the class rows are the Human values',
}

describe('source audit: every engine constant has a real source', () => {
  it('reference data names its origin', () => {
    expect(ref.source).toBe('https://github.com/wowsims/forever')
    expect(ref.commit).toMatch(/^[0-9a-f]{7,}$/)
  })

  it('class base rows equal WoWSims ClassBaseStats, crit per Agility and base crit', () => {
    expect(Object.keys(CLASS_BASE).sort()).toEqual(Object.keys(ref.classes).sort())
    for (const [token, row] of Object.entries(CLASS_BASE)) {
      const theirs = ref.classes[token]
      for (const stat of [...PRIMARIES, 'health', 'attackPower'] as const) {
        expect([token, stat, row[stat]]).toEqual([token, stat, theirs[stat]])
      }
      expect([token, row.critPerAgility]).toEqual([token, ref.critPerAgility[token]])
      expect([token, row.baseCrit]).toEqual([token, ref.extraClassBase[token].physicalCritPercent])
      // WoWSims keeps base dodge as a fraction, and lists only classes that have any.
      expect([token, row.baseDodge]).toEqual([token, Math.round((ref.baseDodge[token] ?? 0) * 1e6) / 1e4])
      expect([token, row.apPerStrength]).toEqual([token, ref.apPerStrength[token]])
      expect(dodgePerAgility(token)).toBe((token === 'ROGUE' || token === 'HUNTER' ? 2 : 1) * ref.critPerAgility[token])
    }
  })

  it('race offsets equal WoWSims RaceOffsets', () => {
    for (const [race, offsets] of Object.entries(RACE_OFFSETS)) {
      if (`race.${race}` in OBSERVED_IN_GAME) continue
      const theirs = ref.races[race]
      expect([race, theirs !== undefined]).toEqual([race, true])
      for (const stat of PRIMARIES) expect([race, stat, offsets[stat] ?? 0]).toEqual([race, stat, theirs[stat] ?? 0])
    }
    expect(RACE_OFFSETS.scourge).toEqual(RACE_OFFSETS.undead)
    expect(RACE_OFFSETS.human).toEqual({})
    // Nothing WoWSims lists is missing from the app.
    for (const race of Object.keys(ref.races)) expect([race, race in RACE_OFFSETS]).toEqual([race, true])
  })

  it('racial bonuses equal WoWSims racials.go', () => {
    expect(racialBonuses('Human')).toEqual({ crit: ref.racials.humanCrit, dodge: 0, spiritMultiplier: ref.racials.humanSpiritMultiplier })
    expect(racialBonuses('NightElf').dodge).toBe(ref.racials.nightElfDodge * 100)
  })

  it('rating conversions equal WoWSims and the game CombatRatings table at level 60', () => {
    expect({ ...RATING_PER }).toEqual(ref.ratingPer)
    const table = ref.combatRatingsLevel60
    expect(RATING_PER.hit).toBe(table['Hit - Melee'])
    expect(RATING_PER.crit).toBe(table['Crit - Melee'])
    expect(RATING_PER.dodge).toBe(table.Dodge)
    expect(RATING_PER.parry).toBe(table.Parry)
    expect(RATING_PER.block).toBe(table.Block)
    expect(RATING_PER.defense).toBe(table['Defense Skill'])
    expect(RATING_PER.expertise).toBe(table.Expertise)
    // The fallback below level 60 relies on the table being flat.
    expect(ref.combatRatingsSameAtEveryLevel).toBe(true)
  })

  it('every conversion equals WoWSims or is a listed live observation', () => {
    const expected: Record<keyof typeof CONVERSIONS, number | undefined> = {
      baseDefense: undefined,
      avoidancePerDefense: ref.avoidancePerDefense,
      healthPerStamina: ref.healthPerStamina,
      armorPerAgility: ref.armorPerAgility,
      baseParry: ref.baseParry * 100,
      baseBlock: ref.baseBlock * 100,
      blockValuePerStrength: ref.blockValuePerStrength,
    }
    // A constant added to CONVERSIONS without a line above fails here.
    expect(Object.keys(CONVERSIONS).sort()).toEqual(Object.keys(expected).sort())
    for (const [key, value] of Object.entries(CONVERSIONS)) {
      const theirs = expected[key as keyof typeof CONVERSIONS]
      if (theirs === undefined) expect([key, `CONVERSIONS.${key}` in OBSERVED_IN_GAME]).toEqual([key, true])
      else expect([key, value]).toEqual([key, theirs])
    }
  })

  it('every rule states a source, and derived rules follow from the reference data', () => {
    for (const [key, rule] of Object.entries(RULES)) {
      if (typeof rule !== 'object') continue
      expect([key, (rule as Rule).source.length > 20]).toEqual([key, true])
      expect([key, /WoWSims Forever|Live game/.test((rule as Rule).source)]).toEqual([key, true])
    }
    const bossCrit = ref.bossCritByLevelDelta[RULES.raidBossLevel - 60]
    expect(RULES.defenseCritImmunity.value).toBe(CONVERSIONS.baseDefense + Math.round(bossCrit / ref.avoidancePerDefense))
    expect(RULES.healthPerStamina.value).toBe(ref.healthPerStamina)
    expect(RULES.baseDefensePerLevel.value * 60).toBe(CONVERSIONS.baseDefense)
  })
})
