import { useEffect, useMemo, useState } from 'react'
import { exportedBuffIds, withPlannedBuffs } from '../engine/buffPlan'
import { effectiveHealth, optimize, scoreSet, type OptimizeResult } from '../engine/optimizer'
import { SIM_TARGET_LEVEL } from '../engine/simRequest'
import { equippedSet, itemsByUid, SET_SLOTS, statLines, toSaved, type GearSet, type StatGoal } from '../engine/sets'
import { pointsFromTalents, pointsToString, withPlannedTalents } from '../engine/talentPlan'
import { goalsFor, unusable, WEIGHTS_SOURCE } from '../engine/upgrades'
import { loadBuilder, saveBuilder } from '../lib/builderStore'
import { useRemembered } from '../lib/remember'
import { formatStat } from '../lib/format'
import { loadItemDb, type DbItem } from '../lib/itemdb'
import { orderStatKeys, statLabel } from '../lib/stats'
import { LOCATION_LABEL, type Snapshot } from '../lib/types'
import { ItemName } from './ItemName'
import { Simulation } from './Simulation'
import { StatGoals } from './StatGoals'

/** The choice that ranks sets by the stat priorities alone. */
const PRIORITIES_ONLY = 'priorities'
/** The choice that ranks sets by effective health against physical hits. */
const EFFECTIVE_HEALTH = 'effective-health'

function show(value: number, unit: string): string {
  return unit === '%' ? `${value.toFixed(2)}%` : formatStat(value)
}

function signed(value: number, unit: string): string {
  const text = show(Math.abs(value), unit)
  return value > 0 ? `+${text}` : value < 0 ? `-${text}` : ''
}

/** Finds the best set the character can make from the gear it owns. */
export function Optimizer({ snapshot, onNavigate }: { snapshot: Snapshot; onNavigate?: (screen: 'builder') => void }) {
  const characterKey = snapshot.character.key
  const [stored, setStored] = useState(() => loadBuilder(characterKey))
  const [db, setDb] = useState<Map<number, DbItem> | null>(null)
  // Kept while the page is open, so the result is still there after a look at another tab.
  const [result, setResult] = useRemembered<{ answer: OptimizeResult; inputs: string } | null>(`optimizer:${snapshot.uid}`, null)
  const [simWinner, setSimWinner] = useState<{ set: GearSet; label: string; by: string } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    // Class and level rules come from the item database. Without it the search still runs on everything owned.
    loadItemDb().then((d) => live && setDb(new Map(d.items.map((i) => [i.id, i]))), () => live && setDb(new Map()))
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    // Read again at save time: other screens keep their own fields in the same record.
    saveBuilder(characterKey, { ...loadBuilder(characterKey), goals: stored.goals, optimizeFor: stored.optimizeFor })
  }, [characterKey, stored.goals, stored.optimizeFor])

  // Talents and buffs as set on their tabs.
  const planned = useMemo(
    () => withPlannedBuffs(withPlannedTalents(snapshot, stored.plannedTalents), stored.plannedBuffs),
    [snapshot, stored.plannedTalents, stored.plannedBuffs],
  )
  const presets = useMemo(() => goalsFor(snapshot.character.class), [snapshot])
  const fallback = presets.find((g) => g.id === 'protection.pre-bis-balanced') ?? presets[0]
  const byHealth = stored.optimizeFor === EFFECTIVE_HEALTH
  const chosen = stored.optimizeFor === PRIORITIES_ONLY || byHealth ? undefined : presets.find((g) => g.id === stored.optimizeFor) ?? fallback
  const goals: StatGoal[] = useMemo(() => stored.goals ?? [], [stored.goals])
  const worn = useMemo(() => equippedSet(planned), [planned])
  const wornLines = useMemo(() => statLines(worn, planned, {}), [worn, planned])
  const byUid = useMemo(() => itemsByUid(snapshot.items), [snapshot])
  const inputs = JSON.stringify([goals, chosen?.id ?? stored.optimizeFor ?? PRIORITIES_ONLY, stored.plannedTalents, stored.plannedBuffs])
  const nothingToRank = !chosen && !byHealth && !goals.some((g) => g.on)

  function run() {
    setBusy(true)
    // Let the button repaint before the search holds the page for a moment.
    setTimeout(() => {
      const answer = optimize(planned, goals, {
        weights: chosen?.weights,
        measure: byHealth ? (lines) => effectiveHealth(lines, SIM_TARGET_LEVEL) : undefined,
        unusable: (item, slotId) => {
          const row = db?.get(item.itemId)
          return row ? unusable(row, planned, slotId) : undefined
        },
      })
      setResult({ answer, inputs })
      setBusy(false)
    }, 30)
  }

  // Search once without being asked, so the result and the simulation are there on arrival.
  const ready = db !== null && !nothingToRank
  useEffect(() => {
    if (ready && result === null && !busy) run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  function openSet(set: GearSet) {
    saveBuilder(characterKey, { ...loadBuilder(characterKey), current: toSaved(set, byUid) })
    onNavigate?.('builder')
  }

  function useSet() {
    if (result) openSet(proven?.set ?? result.answer.best.set)
  }

  // What the simulator is told: the talents and buffs the two tabs hold.
  const talentString = useMemo(
    () => stored.plannedTalents ?? pointsToString(pointsFromTalents(snapshot.character.class, snapshot.talents)),
    [stored.plannedTalents, snapshot],
  )
  const buffIds = useMemo(() => stored.plannedBuffs ?? exportedBuffIds(snapshot), [stored.plannedBuffs, snapshot])

  const answer = result?.answer
  // Once fights are simulated, what is recommended is the set that did best in them, not the stat-weight estimate.
  const proven = useMemo(() => {
    if (!simWinner || !answer) return undefined
    const lines = scoreSet(simWinner.set, planned, goals, undefined, byUid).lines
    const changes = SET_SLOTS.filter((slot) => simWinner.set[slot.id] !== answer.current.set[slot.id]).map((slot) => ({
      slotId: slot.id,
      from: answer.current.set[slot.id] ? byUid.get(answer.current.set[slot.id]!) : undefined,
      to: simWinner.set[slot.id] ? byUid.get(simWinner.set[slot.id]!) : undefined,
    }))
    return { ...simWinner, lines, changes }
  }, [simWinner, answer, planned, goals, byUid])
  const shownChanges = proven?.changes ?? answer?.changes ?? []
  const shownLines = proven?.lines ?? answer?.best.lines ?? []
  const stale = result !== null && result.inputs !== inputs
  const missed = answer?.best.goals.filter((g) => g.on && g.short > 0) ?? []
  const minimums = answer?.best.goals.filter((g) => g.on && g.min !== undefined) ?? []
  const statRows = answer
    ? orderStatKeys(answer.best.lines.map((l) => l.stat)).map((stat) => {
        const now = answer.current.lines.find((l) => l.stat === stat)
        const best = shownLines.find((l) => l.stat === stat) ?? answer.best.lines.find((l) => l.stat === stat)!
        return { stat, unit: best.unit, now: now?.value ?? 0, best: best.value }
      })
    : []

  return (
    <div className="optimizer">
      <div className="optimizer-side">
        <section className="panel">
          <header className="panel-head">
            <h2>
              Optimize for{' '}
              <span
                className="hint"
                title={`The search looks at every piece of gear you own: equipped, bags and bank. First every minimum in your stat priorities must be met. Then the goal is pushed as high as it goes, and a stat above its maximum earns nothing for the part above. Goals are WoWSims' published stat weights (${WEIGHTS_SOURCE}). Talents and buffs are counted as set on the Character page. Effective health is health divided by the share of a physical hit that gets through your armor against a level ${SIM_TARGET_LEVEL} attacker (armor formula from WoWSims Forever). It leaves out dodge, parry, block and Defense, so set minimums for those in your stat priorities.`}
              >
                ?
              </span>
            </h2>
          </header>
          <div className="optimizer-controls">
            <select
              value={chosen?.id ?? (byHealth ? EFFECTIVE_HEALTH : PRIORITIES_ONLY)}
              aria-label="Goal to optimize for"
              onChange={(e) => setStored({ ...stored, optimizeFor: e.target.value })}
            >
              {presets.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.spec}: {g.label}
                </option>
              ))}
              <option value={EFFECTIVE_HEALTH}>Survival: Effective health (physical)</option>
              <option value={PRIORITIES_ONLY}>My stat priorities, in their order</option>
            </select>
            <button type="button" className="primary" disabled={busy || db === null || nothingToRank} onClick={run}>
              {busy ? 'Searching…' : 'Find the best set'}
            </button>
          </div>
          <p className="muted small optimizer-status">
            {nothingToRank
              ? 'Add a stat priority below so there is something to rank sets by.'
              : stale
                ? 'Settings changed since this result. Run the search again.'
                : answer
                  ? `${answer.evaluated.toLocaleString()} sets compared.`
                  : db === null
                    ? 'Loading the item database…'
                    : 'Searches equipped gear, bags and bank.'}
          </p>
        </section>
        <StatGoals
          goals={goals}
          lines={answer && !stale ? answer.best.lines : wornLines}
          choices={orderStatKeys(wornLines.map((l) => l.stat))}
          onChange={(next) => setStored({ ...stored, goals: next })}
        />
      </div>

      <div className="optimizer-main">
        {!answer ? (
          <section className="panel">
            <h2>Best set</h2>
            <p className="muted">
              Pick a goal, set any minimums and maximums in your stat priorities, then run the search. The result is
              compared with the gear you have equipped.
            </p>
          </section>
        ) : (
          <>
            <section className={stale ? 'panel optimizer-result stale' : 'panel optimizer-result'}>
              <header className="panel-head">
                <h2>
                  Best set{' '}
                  <span
                    className="hint"
                    title="Before you simulate, this is the estimate from stat weights, which cannot see effects such as a chance on hit. After you simulate, it is the set that did best in the simulated fights for the ranking you chose, within your limits."
                  >
                    ?
                  </span>
                </h2>
                <button type="button" className="secondary" disabled={shownChanges.length === 0} onClick={useSet}>
                  Open in Character
                </button>
              </header>
              <p className={missed.length > 0 ? 'loss' : 'gain'}>
                {missed.length > 0
                  ? `No set you own meets every minimum. The closest is short by ${missed.map((g) => `${show(g.short, g.unit)} ${statLabel(g.stat)}`).join(', ')}.`
                  : minimums.length > 0
                    ? `All ${minimums.length} ${minimums.length === 1 ? 'minimum is' : 'minimums are'} met.`
                    : 'No minimums are set, so only the goal decides.'}
              </p>
              {byHealth && !proven && (
                <p>
                  Effective health <span className="num-text">{Math.round(answer.current.score).toLocaleString()}</span> equipped,{' '}
                  <span className="num-text">{Math.round(answer.best.score).toLocaleString()}</span> best{' '}
                  <span className={answer.best.score >= answer.current.score ? 'gain' : 'loss'}>
                    ({signed(Math.round(answer.best.score - answer.current.score), '') || 'no change'})
                  </span>
                </p>
              )}
              {chosen && !proven && (
                <p>
                  Goal value <span className="num-text">{answer.current.score.toFixed(1)}</span> equipped,{' '}
                  <span className="num-text">{answer.best.score.toFixed(1)}</span> best{' '}
                  <span className={answer.best.score >= answer.current.score ? 'gain' : 'loss'}>
                    ({signed(Math.round((answer.best.score - answer.current.score) * 10) / 10, '') || 'no change'})
                  </span>
                </p>
              )}
              <p className={proven ? 'gain' : 'muted'}>
                {proven
                  ? proven.label === 'Equipped'
                    ? `Simulated: what you have equipped did best, ranked by ${proven.by}.`
                    : `Simulated: this set did best, ranked by ${proven.by}.`
                  : 'Estimate from stat weights. Simulate below to test it in a fight.'}
              </p>
              {shownChanges.length === 0 ? (
                <p className="muted">What you have equipped is already the best set found.</p>
              ) : (
                <table className="plain optimizer-table">
                  <thead>
                    <tr>
                      <th>Slot</th>
                      <th>Equipped</th>
                      <th>Best</th>
                      <th>Where</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownChanges.map((c) => (
                      <tr key={c.slotId}>
                        <td>{SET_SLOTS.find((s) => s.id === c.slotId)?.label}</td>
                        <td>
                          <ItemName item={c.from} />
                        </td>
                        <td>
                          <ItemName item={c.to} compare={c.from} />
                        </td>
                        <td className="muted">{c.to ? LOCATION_LABEL[c.to.location] : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <Simulation
              snapshot={snapshot}
              current={answer.current}
              top={answer.top}
              talents={talentString}
              buffs={buffIds}
              goals={goals}
              unusable={(item, slotId) => {
                const row = db?.get(item.itemId)
                return row ? unusable(row, planned, slotId) : undefined
              }}
              goalHint={chosen ? `${chosen.spec} ${chosen.label}` : byHealth ? 'protection effective health' : ''}
              stale={stale}
              onOpen={openSet}
              onWinner={setSimWinner}
            />

            <section className={stale ? 'panel optimizer-result stale' : 'panel optimizer-result'}>
              <header className="panel-head">
                <h2>Character sheet</h2>
              </header>
              <table className="plain optimizer-table">
                <thead>
                  <tr>
                    <th>Stat</th>
                    <th className="num">Equipped</th>
                    <th className="num">Best</th>
                    <th className="num">Change</th>
                  </tr>
                </thead>
                <tbody>
                  {statRows.map((r) => (
                    <tr key={r.stat}>
                      <td>{statLabel(r.stat)}</td>
                      <td className="num">{show(r.now, r.unit)}</td>
                      <td className="num">{show(r.best, r.unit)}</td>
                      <td className={r.best > r.now ? 'num gain' : r.best < r.now ? 'num loss' : 'num'}>
                        {signed(Math.round((r.best - r.now) * 100) / 100, r.unit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </>
        )}
      </div>
    </div>
  )
}
