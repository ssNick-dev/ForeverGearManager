import { useEffect, useMemo, useRef, useState } from 'react'
import type { SetScore } from '../engine/optimizer'
import { SET_SLOTS, itemsByUid, type GearSet, type StatGoal } from '../engine/sets'
import { combineSwaps, provenSwaps, trialSwaps } from '../engine/simSearch'
import {
  buildSimRequest, margin, RANKINGS, rankValue, readSimResult, SIM_SOURCE, SIM_TARGET_LEVEL, simSetups, SITE_ITERATIONS,
  type RankBy, type SimOutcome,
} from '../engine/simRequest'
import { loadSimDb, runSims, type SimRun } from '../lib/simRunner'
import type { ItemInstance, Snapshot } from '../lib/types'

/** A quick run: enough fights to tell sets apart, a fraction of the wait of WoWSims' own count. */
const QUICK_ITERATIONS = 1000
/** Fights for each single-item trial. Fewer than a full run: a swap only counts when it wins by more than chance. */
const TRIAL_ITERATIONS = 300
/** Most single-item swaps tried in one run. */
const TRIAL_LIMIT = 40
const PICK = 'Simulation pick'

interface Row {
  label: string
  detail: string
  set: GearSet
  outcome?: SimOutcome
}

function describeDifference(set: GearSet, from: GearSet, names: (uid: string | undefined) => string): string {
  const parts = SET_SLOTS.filter((slot) => set[slot.id] !== from[slot.id]).map((slot) => `${slot.label}: ${names(set[slot.id])}`)
  return parts.join(', ')
}

function Value({ outcome, by, digits = 0 }: { outcome?: SimOutcome; by: RankBy; digits?: number }) {
  if (!outcome) return <span className="muted">…</span>
  if (by === 'deathChance') return <>{outcome.deathChance.toFixed(1)}%</>
  const spread = margin(outcome[by], outcome.iterations)
  return (
    <span title={`95% of runs this long land within ±${spread.toFixed(1)} of this average.`}>
      {outcome[by].avg.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits })}
    </span>
  )
}

/**
 * Runs the optimizer's best few sets, and the equipped one, through the WoWSims
 * simulator and ranks them by what happened in the simulated fights.
 */
export function Simulation({
  snapshot, current, top, talents, buffs, goals, unusable, goalHint, stale, onOpen,
}: {
  snapshot: Snapshot
  current: SetScore
  top: SetScore[]
  /** WoWSims talent string from the Talents tab. */
  talents: string
  /** Spell ids from the Buffs tab. */
  buffs: readonly number[]
  /** Stat priorities: a swap the simulation suggests may not break a minimum. */
  goals: StatGoal[]
  /** Says why the character cannot wear an item in a slot. */
  unusable: (item: ItemInstance, slotId: string) => string | undefined
  /** Name of the optimizer goal, to pick a matching setup to start with. */
  goalHint: string
  stale: boolean
  onOpen: (set: GearSet) => void
}) {
  const setups = useMemo(() => simSetups(snapshot), [snapshot])
  const byUid = useMemo(() => itemsByUid(snapshot.items), [snapshot])
  const guess = useMemo(() => {
    const hint = goalHint.toLowerCase()
    const shield = byUid.get(current.set.offHand ?? '')?.slot === 'Shield'
    const wanted = hint.includes('protection') || (hint === '' && shield)
      ? 'protection'
      : hint.includes('arms') ? 'arms' : hint.includes('2h') ? 'fury-2h' : hint === '' ? 'protection' : 'fury'
    return setups.find((s) => s.id.endsWith(`-${wanted}`)) ?? setups[0]
  }, [setups, goalHint, byUid, current])
  const [setupId, setSetupId] = useState<string | undefined>(undefined)
  const setup = setups.find((s) => s.id === setupId) ?? guess
  const [rankChoice, setRankChoice] = useState<RankBy | undefined>(undefined)
  const rankBy: RankBy = rankChoice ?? (setup?.tank ? 'tps' : 'dps')
  const [iterations, setIterations] = useState(QUICK_ITERATIONS)
  const [outcomes, setOutcomes] = useState<{
    key: string
    rows: (SimOutcome | undefined)[]
    notes: string[]
    /** The set the simulation itself arrived at, when it beats the search's best. */
    pick?: Row
    verdict: string
    /** The ranking the pick was made for. */
    rankedBy: RankBy
  } | null>(null)
  const [progress, setProgress] = useState<{ finished: number; total: number; phase: 'sets' | 'swaps' | 'pick' } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const running = useRef<SimRun | null>(null)

  useEffect(() => () => running.current?.cancel(), [])

  const names = (uid: string | undefined) => (uid ? byUid.get(uid)?.name ?? 'Unknown item' : 'Empty')
  const rows: Row[] = useMemo(() => {
    const list: Row[] = [{ label: 'Equipped', detail: '', set: current.set }]
    const key = (set: GearSet) => SET_SLOTS.map((s) => set[s.id] ?? '').join('|')
    top.forEach((score, index) => {
      if (key(score.set) === key(current.set)) return
      list.push({
        label: index === 0 ? 'Best set' : `Alternative ${index}`,
        detail: index === 0 ? '' : describeDifference(score.set, top[0].set, names),
        set: score.set,
      })
    })
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, top, byUid])
  const runKey = JSON.stringify([rows.map((r) => r.set), setup?.id, talents, buffs])
  const shown = outcomes && outcomes.key === runKey ? outcomes : null

  if (!setup) {
    return (
      <section className="panel">
        <header className="panel-head">
          <h2>Simulated fights</h2>
        </header>
        <p className="muted">
          The WoWSims simulation is set up for Warriors so far. For this class the optimizer ranks sets by stat weights
          and your stat priorities.
        </p>
      </section>
    )
  }

  async function run() {
    if (!setup) return
    running.current?.cancel()
    setError(null)
    setOutcomes(null)
    setProgress({ finished: 0, total: rows.length, phase: 'sets' })
    try {
      const db = await loadSimDb()
      const seed = Math.floor(Math.random() * 2 ** 31)
      // Every set fights with the same random seed, so luck does not decide between them.
      const simulate = async (sets: GearSet[], fights: number, phase: 'sets' | 'swaps' | 'pick') => {
        const built = sets.map((set) => buildSimRequest({ snapshot, set, setup, talents, buffs, db, iterations: fights, seed }))
        setProgress({ finished: 0, total: sets.length, phase })
        const sim = runSims(built.map((b) => ({ request: b.request })), (finished) => setProgress({ finished, total: sets.length, phase }))
        running.current = sim
        const results = await sim.done
        return { outcomes: results.map((r) => readSimResult(r, fights)), notes: built.flatMap((b) => b.notes) }
      }
      const first = await simulate(rows.map((r) => r.set), iterations, 'sets')

      // Then let the simulator try what stat weights cannot judge: items with effects, weapons, and what is equipped.
      const base = top[0].set
      const { trials, skipped } = trialSwaps(snapshot, base, current.set, db, goals, unusable, TRIAL_LIMIT)
      let pick: Row | undefined
      let verdict = 'The simulation found no single swap that beats the best set by more than chance.'
      if (trials.length > 0) {
        const tried = await simulate([base, ...trials.map((t) => t.set)], Math.min(iterations, TRIAL_ITERATIONS), 'swaps')
        const proven = provenSwaps(tried.outcomes[0], trials, tried.outcomes.slice(1), rankBy)
        if (proven.length > 0) {
          const combined = combineSwaps(snapshot, base, proven, goals)
          const key = (set: GearSet) => SET_SLOTS.map((slot) => set[slot.id] ?? '').join('|')
          const known = rows.findIndex((r) => key(r.set) === key(combined.set))
          const swaps = combined.used.map((p) => `${names(p.trial.set[p.trial.slotId])} (${SET_SLOTS.find((slot) => slot.id === p.trial.slotId)?.label})`).join(', ')
          if (known >= 0) {
            verdict = `The simulation prefers ${rows[known].label === 'Equipped' ? 'what you have equipped' : rows[known].label} over the best set: ${swaps}.`
          } else {
            const checked = await simulate([combined.set], iterations, 'pick')
            pick = { label: PICK, detail: describeDifference(combined.set, base, names), set: combined.set, outcome: checked.outcomes[0] }
            verdict = `The simulation changed the best set: ${swaps}. Stat weights cannot see effects such as a chance on hit, so the simulator tried those items in a fight.`
          }
        }
      }
      setOutcomes({
        key: runKey,
        rows: first.outcomes,
        notes: [...new Set([...first.notes, ...(skipped > 0 ? [`${skipped} more swaps were not tried, to keep the wait short.`] : [])])],
        pick,
        verdict,
        rankedBy: rankBy,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      running.current = null
      setProgress(null)
    }
  }

  const ranking = RANKINGS.find((r) => r.id === rankBy)!
  const order = rows.map((row, index) => ({ row, outcome: shown?.rows[index] }))
  const samePick = shown?.rankedBy === rankBy
  if (shown?.pick && samePick) order.push({ row: shown.pick, outcome: shown.pick.outcome })
  if (shown) {
    order.sort((a, b) => {
      const diff = rankValue(a.outcome!, rankBy) - rankValue(b.outcome!, rankBy)
      return ranking.lowerIsBetter ? diff : -diff
    })
  }
  const healing = Number((setup.player.healingModel as { hps?: number } | undefined)?.hps ?? 0)
  const columns: { id: RankBy; label: string; digits: number; hint: string }[] = setup.tank
    ? [
        { id: 'tps', label: 'Threat / s', digits: 0, hint: 'Threat you build on the boss each second.' },
        { id: 'dps', label: 'Damage / s', digits: 0, hint: 'Damage you deal each second.' },
        { id: 'dtps', label: 'Taken / s', digits: 0, hint: 'Damage the boss deals to you each second, after armor, blocks, dodges and parries.' },
        {
          id: 'deathChance',
          label: 'Deaths',
          digits: 1,
          hint: `Share of fights you died in, healed for ${healing.toLocaleString()} a second (WoWSims' starting value). 100% means that healing did not keep up against this boss with this gear and these buffs.`,
        },
      ]
    : [
        { id: 'dps', label: 'Damage / s', digits: 1, hint: 'Damage you deal each second.' },
        { id: 'tps', label: 'Threat / s', digits: 1, hint: 'Threat you build on the boss each second.' },
      ]
  const rankChoices = RANKINGS.filter((r) => columns.some((c) => c.id === r.id))
  const target = `a level ${SIM_TARGET_LEVEL} raid boss`

  return (
    <section className={stale ? 'panel optimizer-result stale' : 'panel optimizer-result'}>
      <header className="panel-head">
        <h2>
          Simulated fights{' '}
          <span
            className="hint"
            title={`Each set fights ${target} in the WoWSims Forever simulator (${SIM_SOURCE}), which runs in your browser. The fight, the boss, the rotation${setup.tank ? ', the healing you receive' : ''} and the debuffs on the boss are the ones WoWSims' own site starts with. Your race, gear, enchants, talents and the buffs and consumables on the Buffs tab are yours. The numbers are averages over the fights; hover one to see how far a run of this length can drift.`}
          >
            ?
          </span>
        </h2>
      </header>
      <div className="sim-controls">
        <label>
          <span className="muted small">Simulate as</span>
          <select value={setup.id} onChange={(e) => { setSetupId(e.target.value); setRankChoice(undefined) }}>
            {setups.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </label>
        <label>
          <span className="muted small">Rank by</span>
          <select value={rankBy} onChange={(e) => setRankChoice(e.target.value as RankBy)}>
            {rankChoices.map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </select>
        </label>
        <label>
          <span className="muted small">Fights per set</span>
          <select value={iterations} onChange={(e) => setIterations(Number(e.target.value))}>
            <option value={QUICK_ITERATIONS}>{QUICK_ITERATIONS.toLocaleString()} (quick)</option>
            <option value={SITE_ITERATIONS}>{SITE_ITERATIONS.toLocaleString()} (as on the WoWSims site)</option>
          </select>
        </label>
        <button type="button" className="primary" disabled={progress !== null || stale} onClick={run}>
          {progress ? 'Simulating…' : 'Simulate'}
        </button>
      </div>
      <p className="muted small optimizer-status">
        {error
          ? <span className="loss">The simulation failed: {error}</span>
          : progress
            ? progress.phase === 'sets' && progress.finished === 0
              ? `Starting the simulator. The first run downloads it (about 6 MB).`
              : progress.phase === 'sets'
                ? `${progress.finished} of ${progress.total} sets simulated.`
                : progress.phase === 'swaps'
                  ? `Trying single swaps the stat weights cannot judge: ${progress.finished} of ${progress.total}.`
                  : 'Checking the combined result.'
            : shown
              ? `Ranked by ${ranking.label.toLowerCase()}, over ${shown.rows[0]?.iterations.toLocaleString()} fights per set. ${samePick ? shown.verdict : 'Simulate again to let the simulation pick for this ranking.'}`
              : `Runs the equipped set and the optimizer's best ${rows.length - 1} through the simulator, then tries swaps the stat weights cannot judge.`}
      </p>
      <table className="plain optimizer-table sim-table">
        <thead>
          <tr>
            <th>Set</th>
            {columns.map((c) => (
              <th key={c.id} className={c.id === rankBy ? 'num sim-ranked' : 'num'} title={c.hint}>{c.label}</th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {order.map(({ row, outcome }, index) => (
            <tr key={row.label} className={shown && index === 0 ? 'sim-first' : undefined}>
              <td>
                {row.label}
                {row.detail && <div className="muted small">{row.detail}</div>}
              </td>
              {columns.map((c) => (
                <td key={c.id} className={c.id === rankBy ? 'num sim-ranked' : 'num'}>
                  <Value outcome={outcome} by={c.id} digits={c.digits} />
                </td>
              ))}
              <td className="num">
                {row.label !== 'Equipped' && (
                  <button type="button" className="secondary small" onClick={() => onOpen(row.set)}>
                    Open
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown?.notes.map((note) => (
        <p key={note} className="muted small">{note}</p>
      ))}
    </section>
  )
}
