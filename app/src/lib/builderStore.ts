import type { SavedSet, StatGoal } from '../engine/sets'

// The set being built, its baselines and saved sets, per character. Kept in
// localStorage: small, and losing it costs a few clicks, not data.
export interface BuilderState {
  current?: SavedSet
  /** Old form of the stat limits: a minimum per stat. Read once into `goals`, then left empty. */
  baselines: Record<string, number>
  /** Stat priorities and ranges, highest priority first. */
  goals?: StatGoal[]
  saved: { name: string; set: SavedSet }[]
  /** Add what the game sheet showed beyond base stats and items. Off by default. */
  includeSheetExtras?: boolean
  /** Count exported talents. On unless false. */
  talents?: boolean
  /** Count buffs that were up at export. On unless false. */
  buffs?: boolean
  /** Spell ids of buffs switched off one by one. */
  disabledAuras?: number[]
  /** A talent build made in the planner, as a WoWSims talent string. Absent: use the exported talents. */
  plannedTalents?: string
  /** Buffs and consumables chosen on the Buffs screen, by spell id. Absent: use the buffs in the export. */
  plannedBuffs?: number[]
  /** Goal the optimizer ranks sets by: a weights preset id, or 'priorities'. */
  optimizeFor?: string
  /** What the simulator ranks the optimizer's top sets by. */
  simRankBy?: 'dps' | 'tps' | 'tmi'
  /** Fights the simulator runs per set. */
  simIterations?: number
}

function readGoals(parsed: { goals?: unknown; baselines?: unknown }): StatGoal[] {
  if (Array.isArray(parsed.goals)) {
    return parsed.goals
      .filter((g): g is StatGoal => !!g && typeof g === 'object' && typeof (g as StatGoal).stat === 'string')
      .map((g) => ({
        stat: g.stat,
        on: g.on !== false,
        min: typeof g.min === 'number' ? g.min : undefined,
        max: typeof g.max === 'number' ? g.max : undefined,
      }))
  }
  // Baselines saved before priorities existed: each was a minimum.
  const old = parsed.baselines && typeof parsed.baselines === 'object' ? (parsed.baselines as Record<string, unknown>) : {}
  return Object.entries(old).flatMap(([stat, min]) => (typeof min === 'number' ? [{ stat, on: true, min }] : []))
}

const key = (characterKey: string) => `wim.builder.v1.${characterKey}`

export function loadBuilder(characterKey: string): BuilderState {
  try {
    const parsed = JSON.parse(localStorage.getItem(key(characterKey)) ?? 'null')
    if (parsed && typeof parsed === 'object') {
      return {
        current: parsed.current,
        baselines: {},
        goals: readGoals(parsed),
        saved: parsed.saved ?? [],
        includeSheetExtras: parsed.includeSheetExtras === true,
        talents: parsed.talents !== false,
        buffs: parsed.buffs !== false,
        disabledAuras: Array.isArray(parsed.disabledAuras) ? parsed.disabledAuras : [],
        plannedTalents: typeof parsed.plannedTalents === 'string' ? parsed.plannedTalents : undefined,
        plannedBuffs: Array.isArray(parsed.plannedBuffs) ? parsed.plannedBuffs.filter((x: unknown) => typeof x === 'number') : undefined,
        optimizeFor: typeof parsed.optimizeFor === 'string' ? parsed.optimizeFor : undefined,
        simRankBy: ['dps', 'tps', 'tmi'].includes(parsed.simRankBy) ? parsed.simRankBy : undefined,
        simIterations: typeof parsed.simIterations === 'number' ? parsed.simIterations : undefined,
      }
    }
  } catch {
    // Unreadable or blocked storage: start fresh.
  }
  return { baselines: {}, saved: [] }
}

export function saveBuilder(characterKey: string, state: BuilderState): void {
  try {
    localStorage.setItem(key(characterKey), JSON.stringify(state))
  } catch {
    // Storage blocked: the builder still works for this visit.
  }
}
