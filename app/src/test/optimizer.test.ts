import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compareSets, optimize, scoreSet } from '../engine/optimizer'
import { candidates, equippedSet, itemsByUid, SET_SLOTS, type GearSet, type StatGoal } from '../engine/sets'
import { goalsFor } from '../engine/upgrades'
import { parseImport } from '../lib/importer'

const live = parseImport(readFileSync(new URL('./fixtures/nightelf-warrior-60-v0.1.4.txt', import.meta.url), 'utf8'))[0]
const byUid = itemsByUid(live.items)
const protection = goalsFor('WARRIOR').find((g) => g.spec === 'Protection')!
const value = (lines: { stat: string; value: number }[], stat: string) => lines.find((l) => l.stat === stat)!.value
const names = (set: GearSet) => Object.values(set).map((uid) => byUid.get(uid!)!.name)

describe('gear optimizer', () => {
  it('never returns a set worse than the one it started from', () => {
    for (const weights of [protection.weights, undefined]) {
      const goals: StatGoal[] = [{ stat: 'stamina', on: true }, { stat: 'defense', on: true }]
      const result = optimize(live, goals, { weights })
      expect(compareSets(result.best, result.current, weights !== undefined)).toBeLessThanOrEqual(0)
      expect(result.evaluated).toBeGreaterThan(100)
    }
  })

  it('raises the goal value with the WoWSims Protection weights', () => {
    const result = optimize(live, [], { weights: protection.weights })
    expect(result.best.score).toBeGreaterThanOrEqual(result.current.score)
    // Every slot holds an item that fits it, and nothing is worn twice.
    const uids = Object.values(result.best.set)
    expect(new Set(uids).size).toBe(uids.length)
    for (const slot of SET_SLOTS) {
      const uid = result.best.set[slot.id]
      if (uid) expect(candidates(slot.id, live.items).some((i) => i.uid === uid), slot.id).toBe(true)
    }
    expect(result.changes.every((c) => c.from !== c.to)).toBe(true)
    // A ring or trinket that stays on is not listed as a change.
    const kept = result.changes.filter((c) => c.to && Object.values(equippedSet(live)).includes(c.to.uid))
    expect(kept).toEqual([])
  })

  it('puts a minimum ahead of the goal', () => {
    const free = optimize(live, [], { weights: protection.weights })
    const hitNow = value(free.best.lines, 'hit')
    // Ask for more hit than the best-scoring set has: the answer gives up score to reach it.
    const reachable = optimize(live, [{ stat: 'hit', on: true }], {})
    const most = value(reachable.best.lines, 'hit')
    expect(most).toBeGreaterThan(hitNow)
    const held = optimize(live, [{ stat: 'hit', on: true, min: most }], { weights: protection.weights })
    expect(held.best.shortfall).toBe(0)
    expect(value(held.best.lines, 'hit')).toBeGreaterThanOrEqual(most)
    expect(held.best.score).toBeLessThanOrEqual(free.best.score)
  })

  it('comes as close as it can when no set meets a minimum', () => {
    const result = optimize(live, [{ stat: 'defense', on: true, min: 2000 }], { weights: protection.weights })
    expect(result.best.shortfall).toBeGreaterThan(0)
    const most = optimize(live, [{ stat: 'defense', on: true }], {})
    expect(value(result.best.lines, 'defense')).toBe(value(most.best.lines, 'defense'))
  })

  it('stops crediting a stat above its maximum', () => {
    const set = equippedSet(live)
    const stamina = value(scoreSet(set, live, [], protection.weights).lines, 'stamina')
    const open = scoreSet(set, live, [{ stat: 'stamina', on: true }], protection.weights)
    const capped = scoreSet(set, live, [{ stat: 'stamina', on: true, max: stamina - 10 }], protection.weights)
    expect(open.score - capped.score).toBeCloseTo(10 * protection.weights.stamina, 5)
    expect(capped.priority).toEqual([stamina - 10])
    const off = scoreSet(set, live, [{ stat: 'stamina', on: false, max: stamina - 10 }], protection.weights)
    expect(off.score).toBe(open.score)
  })

  it('keeps unique-equipped items to their limit and respects what the class cannot wear', () => {
    const result = optimize(live, [], { weights: protection.weights })
    const worn = names(result.best.set)
    expect(new Set(worn).size).toBe(worn.length)
    const banned = result.best.set.head!
    const without = optimize(live, [], { weights: protection.weights, unusable: (item) => (item.uid === banned ? 'test' : undefined), start: {} })
    expect(Object.values(without.best.set)).not.toContain(banned)
  })

  it('follows the priority order when no goal is chosen', () => {
    const a = optimize(live, [{ stat: 'stamina', on: true }, { stat: 'strength', on: true }], {})
    const b = optimize(live, [{ stat: 'strength', on: true }, { stat: 'stamina', on: true }], {})
    expect(value(a.best.lines, 'stamina')).toBeGreaterThanOrEqual(value(b.best.lines, 'stamina'))
    expect(value(b.best.lines, 'strength')).toBeGreaterThanOrEqual(value(a.best.lines, 'strength'))
  })
})

describe("effective health", () => {
  it("follows the armor formula against a level 63 attacker", async () => {
    const { effectiveHealth } = await import("../engine/optimizer");
    const line = (stat: string, value: number) => ({ stat, value }) as never;
    // 5755 armor halves a level 63 attacker's hit (400 + 85 x 63 = 5755), so health counts double.
    expect(effectiveHealth([line("health", 5000), line("armor", 5755)], 63)).toBeCloseTo(10000, 6);
    // Armor never cuts more than 75%.
    expect(effectiveHealth([line("health", 5000), line("armor", 100000)], 63)).toBeCloseTo(20000, 6);
    expect(effectiveHealth([line("health", 5000)], 63)).toBe(5000);
  });
});
