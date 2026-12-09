import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { equippedSet, gearTotals, itemsByUid } from '../engine/sets'
import { summarize, validateSnapshot, type Modifiers } from '../engine/validate'
import { parseImport } from '../lib/importer'
import { fromEnchant, fromTooltip } from '../lib/stats'

// Golden fixtures: two live-game exports of Randy, level 60 Night Elf
// Warrior (build 71346), and reference data from WoWSims Forever.
const load = (name: string) => parseImport(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))[0]
const reference = JSON.parse(readFileSync(new URL('./fixtures/wowsims-reference.json', import.meta.url), 'utf8')) as {
  items: Record<string, { name: string; stats: Record<string, number> }>
  enchants: Record<string, { name: string; stats: Record<string, number> }>
}

/**
 * What Randy had up when the export was taken, read from his talent and
 * buff screenshots (2026-12-09). Each amount is from the in-game tooltip.
 */
const RANDY_TALENTS_AND_BUFFS: Modifiers = {
  // Mark of the Wild (improved): +16 attributes. Power Word: Fortitude: +70 Stamina.
  attributeFlat: { strength: 16, agility: 16, stamina: 16 + 70, intellect: 16, spirit: 16 },
  // Blessing of Kings: +10% attributes.
  attributeMultiplier: 1.1,
  flat: {
    crit: 5, // Cruelty 5/5 (Fury)
    parry: 2, // Deflection 2/5 (Arms)
    block: 5, // Shield Specialization 5/5 (Protection)
    armor: 385, // Mark of the Wild armor
    health: 300, // Might of Stormwind
  },
}

const MEANINGFUL = new Set(['strength', 'agility', 'stamina', 'intellect', 'spirit', 'attackPower', 'hit', 'crit', 'expertise', 'defense', 'block', 'blockValue', 'dodge', 'parry', 'armor'])
const keep = (stats: Record<string, number>) =>
  Object.fromEntries(Object.entries(stats).filter(([k, v]) => MEANINGFUL.has(k) && v))

for (const fixture of ['nightelf-warrior-60.txt', 'randy-nightelf-warrior-60-v0.1.3.txt']) {
  describe(`validation against the live game: ${fixture}`, () => {
    const snapshot = load(fixture)
    const equipped = snapshot.items.filter((i) => i.location === 'equipped')

    it('reads every equipped item exactly as WoWSims Forever lists it', () => {
      const checked = equipped.filter((i) => reference.items[i.itemId])
      expect(checked).toHaveLength(17)
      for (const item of checked) {
        expect({ name: item.name, stats: keep(item.stats) }).toEqual({ name: item.name, stats: reference.items[item.itemId].stats })
      }
    })

    it('reads every enchant exactly as WoWSims Forever lists it, by the effect id in the item link', () => {
      const enchanted = equipped.filter((i) => Number(i.link?.split(':')[2]) > 0)
      expect(enchanted.length).toBe(8)
      for (const item of enchanted) {
        const effectId = item.link!.split(':')[2]
        expect({ item: item.name, stats: keep(item.enchantStats ?? {}) }).toEqual({
          item: item.name,
          stats: reference.enchants[effectId].stats,
        })
      }
    })

    it('agrees with the game on every rating, every rating conversion and every base attribute', () => {
      const checks = validateSnapshot(snapshot).filter((c) => c.group === 'items')
      expect(checks.length).toBeGreaterThanOrEqual(13)
      expect(checks.filter((c) => c.status !== 'match')).toEqual([])
    })

    it('reproduces every number on the in-game sheet once known talents and buffs are added', () => {
      const checks = validateSnapshot(snapshot, RANDY_TALENTS_AND_BUFFS)
      expect(checks.filter((c) => c.status !== 'match')).toEqual([])
      expect(summarize(checks)).toMatchObject({ differs: 0, missing: 0 })
      expect(checks.length).toBeGreaterThanOrEqual(26)
    })

    it('without talents and buffs, leaves exactly their size as the residual', () => {
      const residual = Object.fromEntries(
        validateSnapshot(snapshot)
          .filter((c) => c.status === 'differs')
          .map((c) => [`${c.group}.${c.stat}`, c.residual]),
      )
      expect(residual).toEqual({
        'formula.health': 300,
        'formula.armor': 385,
        'formula.crit': 5,
        'formula.parry': 2,
        'formula.block': 5,
        // Attribute totals: (x + 16) * 1.1, with +70 more Stamina.
        'totals.strength': 43,
        'totals.agility': 29,
        'totals.stamina': 125,
        'totals.intellect': 20,
        'totals.spirit': 23,
      })
    })
  })
}

describe('stat parsing', () => {
  it('reads combined enchants', () => {
    expect(fromEnchant(['Enchanted: Stamina +5 and Armor +40'])).toEqual({ stamina: 5, armor: 40 })
    expect(fromEnchant(['Enchanted: All Stats +3'])).toEqual({ strength: 3, agility: 3, stamina: 3, intellect: 3, spirit: 3 })
    expect(fromEnchant(['Enchanted: Attack Power +10 and Armor +40'])).toEqual({ attackPower: 10, armor: 40 })
    expect(fromEnchant(['Enchanted: Crusader', 'Enchanted: Thorium Spike (20-30)'])).toEqual({})
  })

  it('keeps enchants out of the tooltip fallback so they are not counted twice', () => {
    expect(fromTooltip(['+5 Stamina', 'Enchanted: Stamina +7'])).toEqual({ stamina: 5 })
  })

  it("reads the trinket wording for crit that the item-stats call leaves out (Blackhand's Breadth)", () => {
    const tip = ['Equip: Improves your chance to get a Critical Strike with Melee and Ranged attacks by 1.0%.']
    expect(fromTooltip(tip)).toEqual({ crit: 14 })
  })

  it('enchants add to gear totals for snapshots stored before enchants were read', () => {
    const snapshot = load('nightelf-warrior-60.txt')
    const stripped = snapshot.items.map(({ enchantStats: _drop, ...rest }) => rest)
    const set = equippedSet(snapshot)
    expect(gearTotals(set, itemsByUid(stripped))).toEqual(gearTotals(set, itemsByUid(snapshot.items)))
  })
})
