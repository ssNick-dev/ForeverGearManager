import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { armoryChecks, parseArmoryJson } from '../engine/armory'
import { parseImport } from '../lib/importer'
import type { Snapshot, TalentPoint } from '../lib/types'

// The same live level 60 Night Elf Warrior as the other golden tests, with
// the talents from the player's talent screenshot.
const TALENTS: TalentPoint[] = [
  { tab: 1, tabName: 'Arms', name: 'Deflection', tier: 1, column: 2, rank: 2, maxRank: 5 },
  { tab: 2, tabName: 'Fury', name: 'Cruelty', tier: 1, column: 3, rank: 5, maxRank: 5 },
  { tab: 3, tabName: 'Protection', name: 'Shield Specialization', tier: 1, column: 2, rank: 5, maxRank: 5 },
]
const load = (): Snapshot => ({
  ...parseImport(readFileSync(new URL('./fixtures/nightelf-warrior-60-v0.1.3.txt', import.meta.url), 'utf8'))[0],
  talents: TALENTS,
})

describe('Armory comparison', () => {
  // Read off the official Armory page for this character on 2026-12-09
  // (same gear and enchants as the export). The page showed these seven.
  const ARMORY_PAGE = { health: '6,029', strength: '260', agility: '114', stamina: '308', intellect: '33', spirit: '55', crit: '14%' }

  it('every number the Armory page shows matches the app', () => {
    const checks = armoryChecks(load(), ARMORY_PAGE)
    expect(checks).toHaveLength(7)
    expect(checks.filter((c) => c.status !== 'match')).toEqual([])
    // 13.70% in the app, which the Armory shows as 14%.
    expect(checks.find((c) => c.stat === 'crit')).toMatchObject({ computed: 14, game: 14 })
  })

  it('leaves the buffs in the export out, as the Armory does', () => {
    const buffed = { ...load(), auras: [{ id: 20217, name: 'Blessing of Kings' }] }
    expect(armoryChecks(buffed, ARMORY_PAGE).filter((c) => c.status !== 'match')).toEqual([])
  })

  it('reports a difference instead of hiding it', () => {
    const [check] = armoryChecks(load(), { strength: '257' })
    expect(check).toMatchObject({ status: 'differs', computed: 260, game: 257, residual: -3 })
  })

  it('skips blanks and text that is not a number', () => {
    expect(armoryChecks(load(), { strength: '', agility: 'n/a' })).toEqual([])
  })

  it('reads the profile API statistics shape and skips what it does not find', () => {
    const json = JSON.stringify({
      health: 6029,
      strength: { base: 117, effective: 260 },
      agility: { base: 85, effective: 114 },
      melee_crit: { rating: 42, rating_bonus: 3, value: 13.7 },
      stamina: 'unexpected',
    })
    expect(parseArmoryJson(json)).toEqual({ health: '6029', strength: '260', agility: '114', crit: '13.7' })
    expect(() => parseArmoryJson('not json')).toThrow()
  })
})
