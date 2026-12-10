// Orders gear sets by what the simulator measured for them.

import type { Metric, SimOutcome } from './client'

export type RankBy = 'dps' | 'tps' | 'tmi'

export const RANK_BY: { id: RankBy; label: string; lowerIsBetter?: boolean }[] = [
  { id: 'dps', label: 'Damage (DPS)' },
  { id: 'tps', label: 'Threat (TPS)' },
  { id: 'tmi', label: 'Survival (TMI, lower is safer)', lowerIsBetter: true },
]

/** The goal a preset is for: tanks rank by threat, everyone else by damage. */
export function defaultRankBy(spec: string | undefined): RankBy {
  return spec === 'protection' ? 'tps' : 'dps'
}

/** The 95% margin of the average over `iterations` fights (1.96 standard errors). */
export function margin(metric: Metric, iterations: number): number {
  return iterations > 0 ? (1.96 * metric.stdev) / Math.sqrt(iterations) : 0
}

/** Higher is better for every goal, so TMI counts negatively. */
export function goalValue(outcome: SimOutcome, by: RankBy): number {
  return by === 'tmi' ? -outcome.tmi.avg : outcome[by].avg
}

/** Indexes of the outcomes, best first. Missing outcomes go last, in their order. */
export function rankOrder(outcomes: (SimOutcome | undefined)[], by: RankBy): number[] {
  return outcomes
    .map((outcome, index) => ({ outcome, index }))
    .sort((a, b) => {
      if (!a.outcome || !b.outcome) return Number(!a.outcome) - Number(!b.outcome) || a.index - b.index
      return goalValue(b.outcome, by) - goalValue(a.outcome, by) || a.index - b.index
    })
    .map((r) => r.index)
}

/** True when the best two differ by less than their margins together: more fights are needed to tell them apart. */
export function tooCloseToCall(first: SimOutcome, second: SimOutcome, by: RankBy): boolean {
  const gap = Math.abs(goalValue(first, by) - goalValue(second, by))
  return gap < margin(first[by], first.iterations) + margin(second[by], second.iterations)
}
