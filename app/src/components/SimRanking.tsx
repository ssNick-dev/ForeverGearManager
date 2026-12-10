import { useEffect, useMemo, useRef, useState } from 'react'
import { setChanges, type OptimizeResult } from '../engine/optimizer'
import { SET_SLOTS, type GearSet } from '../engine/sets'
import { loadBuilder, saveBuilder } from '../lib/builderStore'
import { QUALITY_NAMES } from '../lib/stats'
import type { ItemInstance, Snapshot } from '../lib/types'
import { runSims, stopSims, type SimOutcome } from '../sim/client'
import { defaultRankBy, margin, RANK_BY, rankOrder, tooCloseToCall, type RankBy } from '../sim/ranking'
import { buildRequest, simPresets, SIM_SOURCE } from '../sim/request'

const FIGHTS = [
  { n: 300, label: '300 fights (quick)' },
  { n: 1000, label: '1,000 fights' },
  { n: 3000, label: '3,000 fights (precise)' },
]
const DEFAULT_FIGHTS = 1000

interface Row {
  label: string
  set: GearSet
  /** Weighted goal value from the search, for comparison. */
  score: number
}

interface Run {
  /** The inputs the run was made for; a change makes it stale. */
  inputs: string
  outcomes: (SimOutcome | Error | undefined)[]
  skipped: string[]
  done: boolean
}

const keyOf = (set: GearSet) => SET_SLOTS.map((s) => set[s.id] ?? '').join('|')

function fmt(value: number, digits = 1): string {
  return value.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

function ItemName({ item }: { item?: ItemInstance }) {
  if (!item) return <span className="muted">Empty</span>
  return <span className={`q${item.quality}`} title={QUALITY_NAMES[item.quality]}>{item.name}</span>
}

/**
 * Runs WoWSims Forever's simulator on the optimizer's best few sets and the
 * equipped set, and ranks them by the simulated result for the chosen goal.
 */
export function SimRanking({
  snapshot,
  answer,
  presetId,
  stale,
  byUid,
  onOpen,
}: {
  /** The character with the planned talents and buffs. */
  snapshot: Snapshot
  answer: OptimizeResult
  presetId: string | undefined
  stale: boolean
  byUid: Map<string, ItemInstance>
  onOpen: (set: GearSet) => void
}) {
  const characterKey = snapshot.character.key
  const preset = presetId ? simPresets(snapshot.character.class)[presetId] : undefined
  const [rankBy, setRankBy] = useState<RankBy>(() => loadBuilder(characterKey).simRankBy ?? defaultRankBy(preset?.spec))
  const [fights, setFights] = useState(() => loadBuilder(characterKey).simIterations ?? DEFAULT_FIGHTS)
  const [run, setRun] = useState<Run | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const live = useRef(0)

  useEffect(() => {
    saveBuilder(characterKey, { ...loadBuilder(characterKey), simRankBy: rankBy, simIterations: fights })
  }, [characterKey, rankBy, fights])
  useEffect(
    () => () => {
      live.current++
      stopSims()
    },
    [],
  )

  const rows: Row[] = useMemo(() => {
    const out: Row[] = []
    const seen = new Set<string>()
    answer.top.forEach((found, i) => {
      const key = keyOf(found.set)
      if (seen.has(key)) return
      seen.add(key)
      out.push({ label: i === 0 ? 'Best by weights' : `Weights #${i + 1}`, set: found.set, score: found.score })
    })
    if (!seen.has(keyOf(answer.current.set))) out.push({ label: 'Equipped', set: answer.current.set, score: answer.current.score })
    else out[out.findIndex((r) => keyOf(r.set) === keyOf(answer.current.set))].label += ' (equipped)'
    return out
  }, [answer])

  const inputs = JSON.stringify([rows.map((r) => keyOf(r.set)), presetId, fights])
  const running = run !== null && !run.done
  const runStale = run !== null && run.inputs !== inputs

  function simulate() {
    if (!presetId) return
    const token = ++live.current
    // One seed for every set: the same fights, so the differences come from the gear (common random numbers).
    const seed = Math.floor(Math.random() * 2 ** 31)
    const built = rows.map((row) => buildRequest(snapshot, row.set, byUid, presetId, { iterations: fights, seed }))
    const outcomes: Run['outcomes'] = rows.map(() => undefined)
    setPicked(null)
    setRun({ inputs, outcomes: [...outcomes], skipped: built[0]?.skipped ?? [], done: false })
    void runSims(
      built.map((b) => JSON.stringify(b.request)),
      (index, outcome) => {
        if (token !== live.current) return
        outcomes[index] = outcome
        setRun((r) => (r ? { ...r, outcomes: [...outcomes] } : r))
      },
    ).then(() => {
      if (token === live.current) setRun((r) => (r ? { ...r, done: true } : r))
    })
  }

  function cancel() {
    live.current++
    stopSims()
    setRun((r) => (r ? { ...r, done: true } : r))
  }

  const outcomes = run?.outcomes.map((o) => (o instanceof Error ? undefined : o)) ?? []
  // Rows keep their place while the sim runs, so nothing jumps; the ranking applies once every set is done.
  const order = run?.done ? rankOrder(outcomes, rankBy) : rows.map((_, i) => i)
  const ranked = order.filter((i) => outcomes[i])
  const close = ranked.length >= 2 && tooCloseToCall(outcomes[ranked[0]]!, outcomes[ranked[1]]!, rankBy)
  const finished = run?.outcomes.filter((o) => o !== undefined).length ?? 0
  const failed = run?.outcomes.find((o): o is Error => o instanceof Error)
  const pickedRow = picked !== null ? rows[picked] : undefined

  const status = !preset
    ? 'The simulator has a rotation for the WoWSims Warrior presets only. Pick one of those as the goal.'
    : failed
      ? `The sim stopped: ${failed.message}`
      : running
        ? `Simulating… ${finished} of ${rows.length} sets done.`
        : runStale
          ? 'Settings changed since this run. Simulate again.'
          : run
            ? close
              ? `The top two are within the sim's margin. Run more fights to tell them apart.`
              : `${rows.length} sets simulated with ${fmt(fights, 0)} fights each.`
            : `Simulates the search's best sets and your equipped set: ${rows.length} sets in all.`

  const cols: { id: RankBy | 'dtps' | 'death'; label: string; title: string }[] = [
    { id: 'dps', label: 'DPS', title: 'Damage per second' },
    { id: 'tps', label: 'TPS', title: 'Threat per second' },
    { id: 'dtps', label: 'DTPS', title: 'Damage taken per second' },
    { id: 'tmi', label: 'TMI', title: "Theck-Meloree Index: the percent of health to expect lost in a 6-second burst. Lower is safer." },
    { id: 'death', label: 'Death', title: 'Share of fights the character died in, with the incoming healing WoWSims assumes for the spec' },
  ]

  return (
    <section className={stale || runStale ? 'panel optimizer-result sim-ranking stale' : 'panel optimizer-result sim-ranking'}>
      <header className="panel-head">
        <h2>
          Simulated ranking{' '}
          <span
            className="hint"
            title={`Runs WoWSims Forever's own simulator (${SIM_SOURCE}, MIT licence) in your browser on the search's best sets and your equipped set, then ranks them by the goal you pick. Each set fights the same fights. The sim uses your talents and buffs as set on their tabs, the rotation WoWSims pairs with the chosen preset${preset ? ` (${preset.rotationName})` : ''}, the spec's default target debuffs and incoming healing, and WoWSims' default target: a level 63 boss for 180 seconds. The ± is the 95% margin of the average.`}
          >
            ?
          </span>
        </h2>
      </header>
      <div className="optimizer-controls">
        <select value={rankBy} aria-label="Rank the sets by" onChange={(e) => setRankBy(e.target.value as RankBy)}>
          {RANK_BY.map((r) => (
            <option key={r.id} value={r.id}>
              Rank by {r.label}
            </option>
          ))}
        </select>
        <select value={fights} aria-label="Fights per set" disabled={running} onChange={(e) => setFights(Number(e.target.value))}>
          {FIGHTS.map((f) => (
            <option key={f.n} value={f.n}>
              {f.label}
            </option>
          ))}
        </select>
        {running ? (
          <button type="button" className="secondary" onClick={cancel}>
            Stop
          </button>
        ) : (
          <button type="button" className="primary" disabled={!preset || stale} onClick={simulate}>
            Simulate sets
          </button>
        )}
      </div>
      <p className={failed ? 'loss small optimizer-status' : 'muted small optimizer-status'}>{status}</p>
      {run && run.skipped.length > 0 && (
        <p className="muted small">Not in the sim, so not counted: {run.skipped.join(', ')}.</p>
      )}
      <table className="plain optimizer-table sim-table">
        <thead>
          <tr>
            <th className="sim-rank">#</th>
            <th>Set</th>
            <th className="num" title="Weighted goal value from the search">Weights</th>
            {cols.map((c) => (
              <th key={c.id} className={c.id === rankBy ? 'num sim-ranked' : 'num'} title={c.title}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {order.map((i, place) => {
            const row = rows[i]
            const outcome = run?.outcomes[i]
            const ok = outcome && !(outcome instanceof Error) ? outcome : undefined
            const cell = (id: (typeof cols)[number]['id']) => {
              if (!ok) return <span className="muted">{running && outcome === undefined ? '…' : '–'}</span>
              if (id === 'death') return `${fmt(ok.death * 100)}%`
              const m = ok[id]
              return (
                <>
                  {fmt(m.avg, id === 'tmi' ? 2 : 1)}
                  {id === rankBy && <span className="muted small"> ±{fmt(margin(m, ok.iterations), id === 'tmi' ? 2 : 1)}</span>}
                </>
              )
            }
            return (
              <tr
                key={keyOf(row.set)}
                className={picked === i ? 'sim-row picked' : 'sim-row'}
                onClick={() => setPicked(picked === i ? null : i)}
                aria-selected={picked === i}
              >
                <td className="sim-rank">{run?.done && ok ? place + 1 : ''}</td>
                <td>{row.label}</td>
                <td className="num">{fmt(row.score)}</td>
                {cols.map((c) => (
                  <td key={c.id} className={c.id === rankBy ? 'num sim-ranked' : 'num'}>
                    {cell(c.id)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="muted small sim-pick-hint">{pickedRow ? '' : 'Click a set to see how it differs from what you have equipped.'}</p>
      {pickedRow && (
        <div className="sim-picked">
          <header className="panel-head">
            <h3>{pickedRow.label}</h3>
            <button
              type="button"
              className="secondary"
              disabled={keyOf(pickedRow.set) === keyOf(answer.current.set)}
              onClick={() => onOpen(pickedRow.set)}
            >
              Open in Character
            </button>
          </header>
          {(() => {
            const changes = setChanges(pickedRow.set, answer.current.set, byUid)
            return changes.length === 0 ? (
              <p className="muted">This is the gear you have equipped.</p>
            ) : (
              <table className="plain optimizer-table">
                <thead>
                  <tr>
                    <th>Slot</th>
                    <th>Equipped</th>
                    <th>This set</th>
                  </tr>
                </thead>
                <tbody>
                  {changes.map((c) => (
                    <tr key={c.slotId}>
                      <td>{SET_SLOTS.find((s) => s.id === c.slotId)?.label}</td>
                      <td>
                        <ItemName item={c.from} />
                      </td>
                      <td>
                        <ItemName item={c.to} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          })()}
        </div>
      )}
    </section>
  )
}

