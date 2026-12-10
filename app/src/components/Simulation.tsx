import { useEffect, useMemo, useRef, useState } from 'react'
import type { SetScore } from '../engine/optimizer'
import { SET_SLOTS, itemsByUid, type GearSet } from '../engine/sets'
import {
  buildSimRequest, margin, RANKINGS, rankValue, readSimResult, SIM_SOURCE, SIM_TARGET_LEVEL, simSetups, SITE_ITERATIONS,
  type RankBy, type SimOutcome,
} from '../engine/simRequest'
import { loadSimDb, runSims, type SimRun } from '../lib/simRunner'
import type { Snapshot } from '../lib/types'

/** A quick run: enough fights to tell sets apart, a fraction of the wait of WoWSims' own count. */
const QUICK_ITERATIONS = 1000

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
  snapshot, current, top, talents, buffs, goalHint, stale, onOpen,
}: {
  snapshot: Snapshot
  current: SetScore
  top: SetScore[]
  /** WoWSims talent string from the Talents tab. */
  talents: string
  /** Spell ids from the Buffs tab. */
  buffs: readonly number[]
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
  const [outcomes, setOutcomes] = useState<{ key: string; rows: (SimOutcome | undefined)[]; notes: string[] } | null>(null)
  const [progress, setProgress] = useState<{ finished: number; total: number } | null>(null)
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
    setProgress({ finished: 0, total: rows.length })
    try {
      const db = await loadSimDb()
      const seed = Math.floor(Math.random() * 2 ** 31)
      // Every set fights with the same random seed, so luck does not decide between them.
      const built = rows.map((row) => buildSimRequest({ snapshot, set: row.set, setup, talents, buffs, db, iterations, seed }))
      const sim = runSims(built.map((b) => ({ request: b.request })), (finished) => setProgress({ finished, total: rows.length }))
      running.current = sim
      const results = await sim.done
      setOutcomes({
        key: runKey,
        rows: results.map((r) => readSimResult(r, iterations)),
        notes: [...new Set(built.flatMap((b) => b.notes))],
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
            ? progress.finished === 0
              ? `Starting the simulator. The first run downloads it (about 6 MB).`
              : `${progress.finished} of ${progress.total} sets simulated.`
            : shown
              ? `Ranked by ${ranking.label.toLowerCase()}, over ${shown.rows[0]?.iterations.toLocaleString()} fights per set.`
              : `Runs the equipped set and the optimizer's best ${rows.length - 1} through the simulator.`}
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
