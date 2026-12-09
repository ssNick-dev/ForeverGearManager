import type { SavedSet } from '../engine/sets'

// The set being built, its baselines and saved sets, per character. Kept in
// localStorage: small, and losing it costs a few clicks, not data.
export interface BuilderState {
  current?: SavedSet
  baselines: Record<string, number>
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
}

const key = (characterKey: string) => `wim.builder.v1.${characterKey}`

export function loadBuilder(characterKey: string): BuilderState {
  try {
    const parsed = JSON.parse(localStorage.getItem(key(characterKey)) ?? 'null')
    if (parsed && typeof parsed === 'object') {
      return {
        current: parsed.current,
        baselines: parsed.baselines ?? {},
        saved: parsed.saved ?? [],
        includeSheetExtras: parsed.includeSheetExtras === true,
        talents: parsed.talents !== false,
        buffs: parsed.buffs !== false,
        disabledAuras: Array.isArray(parsed.disabledAuras) ? parsed.disabledAuras : [],
        plannedTalents: typeof parsed.plannedTalents === 'string' ? parsed.plannedTalents : undefined,
        plannedBuffs: Array.isArray(parsed.plannedBuffs) ? parsed.plannedBuffs.filter((x: unknown) => typeof x === 'number') : undefined,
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
