import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { equippedSet, itemsByUid } from '../engine/sets'
import { combineSwaps, hasHiddenEffect, provenSwaps, trialSwaps } from '../engine/simSearch'
import type { SimDb, SimOutcome } from '../engine/simRequest'
import { parseImport } from '../lib/importer'

const live = parseImport(readFileSync(new URL('./fixtures/nightelf-warrior-60-v0.1.4.txt', import.meta.url), 'utf8'))[0]
const db = JSON.parse(readFileSync(new URL('../../public/sim/simdb.json', import.meta.url), 'utf8')) as SimDb
const byUid = itemsByUid(live.items)
const worn = equippedSet(live)
const find = (name: string) => live.items.find((i) => i.name === name)!
const outcome = (tps: number, stdev = 30): SimOutcome => ({
  dps: { avg: tps / 3, stdev: 10 }, tps: { avg: tps, stdev }, dtps: { avg: 1000, stdev: 80 }, deathChance: 50, iterations: 300,
})

describe('simulation-guided swaps', () => {
  // The case that prompted this: Iceblade Hacker's damage comes from effects on hit, which no stat weight counts.
  const iceblade = find('Iceblade Hacker')
  const cinderedge = find('Cinderedge Crescent')

  it('knows which items do something the stat weights cannot see', () => {
    expect(hasHiddenEffect(iceblade, db)).toBe(true)
    expect(hasHiddenEffect(cinderedge, db)).toBe(false)
  })

  it('tries every owned weapon, items with effects and the equipped item, each as one swap', () => {
    const base = { ...worn, mainHand: cinderedge.uid }
    const { trials } = trialSwaps(live, base, worn, db, [], () => undefined, 100)
    expect(trials.some((t) => t.slotId === 'mainHand' && t.item.uid === iceblade.uid)).toBe(true)
    for (const t of trials) {
      const changed = Object.keys({ ...base, ...t.set }).filter((slot) => t.set[slot] !== base[slot])
      // One slot changes; a two-hander also empties the off hand.
      expect(changed.filter((slot) => slot !== 'offHand' || t.slotId === 'offHand')).toEqual([t.slotId])
      expect(new Set(Object.values(t.set)).size).toBe(Object.values(t.set).length)
      expect(t.slotId === 'mainHand' || t.slotId === 'offHand' || t.item.uid === worn[t.slotId] || hasHiddenEffect(t.item, db)).toBe(true)
    }
    // Items the character cannot use are never tried, and the limit holds.
    expect(trialSwaps(live, base, worn, db, [], () => 'no', 100).trials).toEqual([])
    const limited = trialSwaps(live, base, worn, db, [], () => undefined, 3)
    expect(limited.trials).toHaveLength(3)
    expect(limited.skipped).toBe(trials.length - 3)
  })

  it('leaves out a swap that would miss a minimum the base set meets', () => {
    const base = { ...worn, mainHand: cinderedge.uid }
    const open = trialSwaps(live, base, worn, db, [], () => undefined, 100).trials
    const strict = trialSwaps(live, base, worn, db, [{ stat: 'stamina', on: true, min: 1e6 }], () => undefined, 100).trials
    // Nothing reaches that minimum, so only swaps that do not lose Stamina remain.
    expect(strict.length).toBeLessThan(open.length)
  })

  it('accepts a swap only when it wins by more than chance, and combines the winners', () => {
    const base = { ...worn, mainHand: cinderedge.uid }
    const { trials } = trialSwaps(live, base, worn, db, [], () => undefined, 100)
    const index = trials.findIndex((t) => t.item.uid === iceblade.uid)
    const results = trials.map((_, i) => outcome(i === index ? 1300 : 1152))
    const proven = provenSwaps(outcome(1150), trials, results, 'tps')
    // +2 threat is inside the noise of 300 fights; +150 is not.
    expect(proven.map((p) => p.trial.item.name)).toEqual(['Iceblade Hacker'])
    expect(proven[0].gain).toBe(150)
    const combined = combineSwaps(live, base, proven, [])
    expect(byUid.get(combined.set.mainHand!)!.name).toBe('Iceblade Hacker')
    expect({ ...combined.set, mainHand: undefined }).toEqual({ ...base, mainHand: undefined })
    // Ranked the other way round, lower is better: a higher number is no gain.
    expect(provenSwaps(outcome(1150), trials, results, 'dtps')).toEqual([])
  })
})
