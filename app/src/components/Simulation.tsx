import { useEffect, useMemo, useRef, useState } from 'react'
import type { SetScore } from '../engine/optimizer'
import { scoreSet } from '../engine/optimizer'
import { SET_SLOTS, itemsByUid, type GearSet, type StatGoal } from '../engine/sets'
import { combineSwaps, provenSwaps, trialSwaps } from '../engine/simSearch'
import {
  buildSimRequest, margin, RANKINGS, rankValue, readSimResult, SIM_SOURCE, SIM_TARGET_LEVEL, simSetups, SITE_ITERATIONS,
  type RankBy, type SimOutcome,
} from '../engine/simRequest'
import { loadBuilder, saveBuilder } from '../lib/builderStore'
import { useRemembered } from '../lib/remember'
import { CANCELLED, loadSimDb, runSims, warmSimulator, type SimRun } from '../lib/simRunner'
import type { ItemInstance, Snapshot } from '../lib/types'
import { ItemName } from './ItemName'

/** A quick run: enough fights to tell sets apart, a fraction of the wait of WoWSims' own count. */
const QUICK_ITERATIONS = 1000
/** Fights for each single-item trial. Fewer than a full run: a swap only counts when it wins by more than chance. */
const TRIAL_ITERATIONS = 300
/** Most single-item swaps tried in one run: every candidate is tried. */
const TRIAL_LIMIT = Infinity
const PICK = 'Simulation pick'

/** One slot of a set that differs from the set it is compared with. */
interface Difference {
  slot: string
  item?: ItemInstance
  /** What the compared set has in that slot. */
  from?: ItemInstance
}

/** What a simulated set must keep to count. */
interface Limits {
  tps?: number
  dps?: number
  dtps?: number
}

function meets(outcome: SimOutcome, limits: Limits): boolean {
  return (
    (limits.tps === undefined || outcome.tps.avg >= limits.tps) &&
    (limits.dps === undefined || outcome.dps.avg >= limits.dps) &&
    (limits.dtps === undefined || outcome.dtps.avg <= limits.dtps)
  )
}

interface Row {
  label: string
  detail: Difference[]
  set: GearSet
  outcome?: SimOutcome
}

function describeDifference(set: GearSet, from: GearSet, byUid: Map<string, ItemInstance>): Difference[] {
  return SET_SLOTS.filter((slot) => set[slot.id] !== from[slot.id]).map((slot) => ({
    slot: slot.label,
    item: set[slot.id] ? byUid.get(set[slot.id]!) : undefined,
    from: from[slot.id] ? byUid.get(from[slot.id]!) : undefined,
  }))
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
export function Simulation(props: Parameters<typeof SimulationPanel>[0]) {
  // Decided out here so the panel below always runs the same hooks.
  if (simSetups(props.snapshot).length === 0) {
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
  return <SimulationPanel {...props} />
}

function SimulationPanel({
  snapshot, current, top, talents, buffs, goals, unusable, goalHint, stale, onOpen, onWinner,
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
  /** Told which set the simulation ranks first within the limits; null while there is no result. */
  onWinner?: (winner: { set: GearSet; label: string; by: string } | null) => void
}) {
  const characterKey = snapshot.character.key
  const memory = `sim:${snapshot.uid}`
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
  const [setupId, setSetupId] = useRemembered<string | undefined>(`${memory}:setup`, undefined)
  const setup = setups.find((s) => s.id === setupId) ?? guess
  const [rankChoice, setRankChoice] = useRemembered<RankBy | undefined>(`${memory}:rank`, undefined)
  const rankBy: RankBy = rankChoice ?? (setup?.tank ? (goalHint.includes('effective health') ? 'dtps' : 'tps') : 'dps')
  const [iterations, setIterations] = useRemembered(`${memory}:fights`, QUICK_ITERATIONS)
  const [limits, setLimitState] = useState<Limits>(() => loadBuilder(characterKey).simLimits ?? {})
  const setLimit = (id: keyof Limits, text: string) => {
    const value = Number(text)
    const next = { ...limits, [id]: text.trim() !== '' && Number.isFinite(value) && value > 0 ? value : undefined }
    setLimitState(next)
    // Read again at save time: other screens keep their own fields in the same record.
    saveBuilder(characterKey, { ...loadBuilder(characterKey), simLimits: next })
  }
  const limitKey = JSON.stringify([limits.tps ?? 0, limits.dps ?? 0, limits.dtps ?? 0])
  const [outcomes, setOutcomes] = useRemembered<{
    key: string
    rows: (SimOutcome | undefined)[]
    notes: string[]
    /** The set the simulation itself arrived at, when it beats the search's best. */
    pick?: Row
    verdict: string
    /** The ranking and the limits the pick was made for. */
    rankedBy: RankBy
    limits: string
  } | null>(`${memory}:result`, null)
  const [progress, setProgress] = useState<{
    /** What the run is doing now. */
    text: string
    /** Fights finished and planned over the whole run. */
    fights: number
    planned: number
    startedAt: number
  } | null>(null)
  const [now, setNow] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const running = useRef<SimRun | null>(null)

  useEffect(() => () => running.current?.cancel(), [])
  // Fetch the simulator while the player reads the result, so Simulate starts at once.
  useEffect(() => {
    if (setups.length > 0) warmSimulator()
  }, [setups])
  const busy = progress !== null
  useEffect(() => {
    if (!busy) return
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [busy])

  const names = (uid: string | undefined) => (uid ? byUid.get(uid)?.name ?? 'Unknown item' : 'Empty')
  const rows: Row[] = useMemo(() => {
    const list: Row[] = [{ label: 'Equipped', detail: [], set: current.set }]
    const key = (set: GearSet) => SET_SLOTS.map((s) => set[s.id] ?? '').join('|')
    top.forEach((score, index) => {
      if (key(score.set) === key(current.set)) return
      list.push({
        label: index === 0 ? 'Best set' : `Alternative ${index}`,
        detail: index === 0 ? [] : describeDifference(score.set, top[0].set, byUid),
        set: score.set,
      })
    })
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, top, byUid])
  const runKey = JSON.stringify([snapshot.uid, rows.map((r) => r.set), setup?.id, talents, buffs])
  const shown = outcomes && outcomes.key === runKey ? outcomes : null

  async function run() {
    if (!setup) return
    running.current?.cancel()
    setError(null)
    setOutcomes(null)
    const startedAt = Date.now()
    setNow(startedAt)
    const trialFights = Math.min(iterations, TRIAL_ITERATIONS)
    // A first estimate; the swap count is known once the database is loaded.
    let planned = rows.length * iterations
    let fights = 0
    const say = (text: string) => setProgress({ text, fights, planned, startedAt })
    say('Starting the simulator…')
    try {
      const db = await loadSimDb()
      const seed = Math.floor(Math.random() * 2 ** 31)
      // Every set fights with the same random seed, so luck does not decide between them.
      const simulate = async (sets: GearSet[], count: number, what: string) => {
        const built = sets.map((set) => buildSimRequest({ snapshot, set, setup, talents, buffs, db, iterations: count, seed }))
        let started = false
        const sim = runSims(
          built.map((b) => ({ request: b.request })),
          (finished) => {
            fights += count
            say(`${what}: ${finished} of ${sets.length} done.`)
          },
          {
            onDownload: (megabytes) => say(`Downloading the simulator: ${megabytes.toFixed(0)} MB of 35 MB. This happens once.`),
            onStarted: () => {
              if (!started) say(`${what}: 0 of ${sets.length} done.`)
              started = true
            },
            // Slow computers need far longer than this one measured; only a true hang should trip it.
            quietLimitMs: Math.max(120_000, count * 100),
          },
        )
        running.current = sim
        const results = await sim.done
        return { outcomes: results.map((r) => readSimResult(r, count)), notes: built.flatMap((b) => b.notes) }
      }
      const first = await simulate(rows.map((r) => r.set), iterations, 'Simulating your sets')

      // Then let the simulator try what stat weights cannot judge: items with effects, weapons, and what is equipped.
      // The swaps start from whichever simulated set did best, so the pick can never end below it.
      // A set that misses a minimum the search's best set meets cannot be the start.
      const allowed = scoreSet(top[0].set, snapshot, goals, undefined, byUid).shortfall + 1e-9
      const better = (a: SimOutcome, b: SimOutcome) => (rankValue(a, rankBy) - rankValue(b, rankBy)) * (ranking.lowerIsBetter ? -1 : 1)
      let start = rows.findIndex((r) => r.set === top[0].set)
      if (start < 0) start = 0
      rows.forEach((row, index) => {
        if (scoreSet(row.set, snapshot, goals, undefined, byUid).shortfall > allowed) return
        const fits = meets(first.outcomes[index], limits)
        const startFits = meets(first.outcomes[start], limits)
        // A set inside the limits always goes before one outside them.
        if (fits !== startFits ? fits : better(first.outcomes[index], first.outcomes[start]) > 0) start = index
      })
      const baseFits = meets(first.outcomes[start], limits)
      const base = rows[start].set
      const baseName = rows[start].label === 'Equipped' ? 'what you have equipped' : `the ${rows[start].label.toLowerCase()}`
      const { trials, skipped } = trialSwaps(snapshot, base, current.set, db, goals, unusable, TRIAL_LIMIT)
      if (trials.length > 0) planned += (trials.length + 1) * trialFights
      let pick: Row | undefined
      let verdict = `Best in the simulation is ${baseName}. No single item swap beats it by more than chance.`
      if (trials.length > 0) {
        const tried = await simulate([base, ...trials.map((t) => t.set)], trialFights, 'Trying single item swaps')
        // A swap that takes a set inside the limits outside them is not an improvement.
        const proven = provenSwaps(tried.outcomes[0], trials, tried.outcomes.slice(1), rankBy).filter(
          (p) => !baseFits || meets(tried.outcomes[1 + trials.indexOf(p.trial)], limits),
        )
        if (proven.length > 0) {
          const combined = combineSwaps(snapshot, base, proven, goals)
          const key = (set: GearSet) => SET_SLOTS.map((slot) => set[slot.id] ?? '').join('|')
          const known = rows.findIndex((r) => key(r.set) === key(combined.set))
          const swaps = combined.used.map((p) => `${names(p.trial.set[p.trial.slotId])} (${SET_SLOTS.find((slot) => slot.id === p.trial.slotId)?.label})`).join(', ')
          if (known < 0) {
            planned += iterations
            const checked = await simulate([combined.set], iterations, 'Checking the combined result')
            // Kept only when the full run confirms it against the set it started from.
            if (provenSwaps(first.outcomes[start], [proven[0].trial], [checked.outcomes[0]], rankBy).length > 0 && (!baseFits || meets(checked.outcomes[0], limits))) {
              pick = { label: PICK, detail: describeDifference(combined.set, base, byUid), set: combined.set, outcome: checked.outcomes[0] }
              verdict = `The simulation improved on ${baseName}: ${swaps}. Stat weights cannot see effects such as a chance on hit, so the simulator tried those items in a fight.`
            } else {
              verdict = `Best in the simulation is ${baseName}. Some swaps looked better in short trials (${swaps}) but not over the full run.`
            }
          }
        }
      }
      setOutcomes({
        key: runKey,
        rows: first.outcomes,
        notes: [...new Set([...first.notes, ...(skipped > 0 ? [`${skipped} more swaps were not tried, to keep the wait short.`] : [])])],
        pick,
        verdict: baseFits ? verdict : `No simulated set keeps your limits. ${verdict}`,
        rankedBy: rankBy,
        limits: limitKey,
      })
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      if (message !== CANCELLED) setError(message)
    } finally {
      running.current = null
      setProgress(null)
    }
  }

  const ranking = RANKINGS.find((r) => r.id === rankBy)!
  const order = rows.map((row, index) => ({ row, outcome: shown?.rows[index] }))
  const samePick = shown?.rankedBy === rankBy && shown?.limits === limitKey
  if (shown?.pick && samePick) order.push({ row: shown.pick, outcome: shown.pick.outcome })
  if (shown) {
    order.sort((a, b) => {
      const fits = Number(meets(b.outcome!, limits)) - Number(meets(a.outcome!, limits))
      if (fits !== 0) return fits
      const diff = rankValue(a.outcome!, rankBy) - rankValue(b.outcome!, rankBy)
      return ranking.lowerIsBetter ? diff : -diff
    })
  }
  const winner = shown && order[0]?.outcome && meets(order[0].outcome, limits) ? order[0].row : undefined
  const winnerKey = winner ? `${winner.label}|${SET_SLOTS.map((slot) => winner.set[slot.id] ?? '').join('|')}|${rankBy}` : ''
  useEffect(() => {
    onWinner?.(winner && !stale ? { set: winner.set, label: winner.label, by: ranking.label.toLowerCase() } : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [winnerKey, stale])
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
            title={`Each set fights ${target} in the WoWSims Forever simulator (${SIM_SOURCE}), which runs in your browser. The fight, the boss, the rotation${setup.tank ? ', the healing you receive' : ''} and the debuffs on the boss are the ones WoWSims' own site starts with. Your race, gear, enchants, talents and the buffs and consumables set on the Character page are yours. The numbers are averages over the fights; hover one to see how far a run of this length can drift.`}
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
        {(setup.tank ? (['tps', 'dps', 'dtps'] as const) : (['dps', 'tps'] as const)).map((id) => (
          <label key={id} className="sim-limit">
            <span className="muted small">{id === 'tps' ? 'Min threat / s' : id === 'dps' ? 'Min damage / s' : 'Max taken / s'}</span>
            <input
              type="number"
              min={0}
              inputMode="numeric"
              placeholder="Any"
              value={limits[id] ?? ''}
              onChange={(e) => setLimit(id, e.target.value)}
            />
          </label>
        ))}
        {/* One button in one place: it turns into Stop while a run is going. */}
        {progress ? (
          <button type="button" className="secondary" onClick={() => running.current?.cancel()}>
            Stop
          </button>
        ) : (
          <button type="button" className="primary" disabled={stale} onClick={run}>
            Simulate
          </button>
        )}
      </div>
      <div className="sim-progress" aria-hidden={!progress}>
        <div className="sim-progress-bar" style={{ width: progress ? `${Math.min(100, (progress.fights / progress.planned) * 100)}%` : shown ? '100%' : '0%' }} />
      </div>
      <p className="muted small optimizer-status" aria-live="polite">
        {error
          ? <span className="loss">The simulation failed: {error} Nothing was changed. Try again, and reload the page if it keeps failing.</span>
          : progress
            ? `${progress.text} ${Math.max(0, Math.round((now - progress.startedAt) / 1000))} s so far${
                progress.fights > 0 && progress.fights < progress.planned
                  ? `, about ${Math.max(1, Math.round(((now - progress.startedAt) / progress.fights) * (progress.planned - progress.fights) / 1000))} s left`
                  : ''
              }.`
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
            <tr
              key={row.label}
              className={outcome && !meets(outcome, limits) ? 'sim-outside' : shown && index === 0 ? 'sim-first' : undefined}
              title={outcome && !meets(outcome, limits) ? 'Outside your limits.' : undefined}
            >
              <td>
                {row.label}
                {row.detail.length > 0 && (
                  <div className="muted small">
                    {row.detail.map((d, i) => (
                      <span key={d.slot}>
                        {i > 0 && ', '}
                        {d.slot}: <ItemName item={d.item} compare={d.from} />
                      </span>
                    ))}
                  </div>
                )}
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
