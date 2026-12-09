import { useEffect, useMemo, useState } from 'react'
import { RULES } from '../engine/rules'
import {
  assign, candidates, checkBaselines, equippedSet, estimatedHealth, fromSaved, itemsByUid, offHandBlocked,
  SET_SLOTS, statLines, toSaved, type GearSet,
} from '../engine/sets'
import { loadBuilder, saveBuilder, type BuilderState } from '../lib/builderStore'
import { formatStat } from '../lib/format'
import { orderStatKeys, statLabel, statShort } from '../lib/stats'
import { LOCATION_LABEL, type ItemInstance, type Snapshot } from '../lib/types'
import { ItemIcon } from './ItemTile'
import { ItemTooltip } from './ItemTooltip'

const LEFT = ['head', 'neck', 'shoulder', 'back', 'chest', 'wrist']
const RIGHT = ['hands', 'waist', 'legs', 'feet', 'finger1', 'finger2', 'trinket1', 'trinket2']
const BOTTOM = ['mainHand', 'offHand', 'ranged']
const SLOT = new Map(SET_SLOTS.map((s) => [s.id, s]))

const BASIS_NOTE = {
  sheet: 'character total',
  rule: 'level base plus items, no talents',
  gear: 'items only',
} as const

const BASIS_HELP = {
  sheet: '',
  rule: 'Base worked out from your level, plus item stats. Talents and racial bonuses are not included.',
  gear: 'Sum of item stats. No base value is known for this stat yet.',
} as const

function signed(n: number): string {
  return (n > 0 ? '+' : '−') + formatStat(Math.abs(n))
}

export function SetBuilder({ snapshot }: { snapshot: Snapshot }) {
  const characterKey = snapshot.character.key
  const byUid = useMemo(() => itemsByUid(snapshot.items), [snapshot])
  const worn = useMemo(() => equippedSet(snapshot), [snapshot])

  const [stored, setStored] = useState<BuilderState>(() => loadBuilder(characterKey))
  const [set, setSet] = useState<GearSet>(() =>
    stored.current ? fromSaved(stored.current, snapshot.items).set : worn,
  )
  const [activeSlot, setActiveSlot] = useState<string>('head')
  const [rankBy, setRankBy] = useState('')
  const [name, setName] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [newStat, setNewStat] = useState('')
  const [hover, setHover] = useState<{ item: ItemInstance; anchor: DOMRect } | null>(null)

  // Persist the working set and baselines as they change.
  useEffect(() => {
    saveBuilder(characterKey, { ...stored, current: toSaved(set, byUid) })
  }, [characterKey, stored, set, byUid])

  const lines = useMemo(() => statLines(set, snapshot), [set, snapshot])
  const health = useMemo(() => estimatedHealth(set, snapshot), [set, snapshot])
  const wornHealth = useMemo(() => estimatedHealth(worn, snapshot), [worn, snapshot])
  const orderedLines = orderStatKeys(lines.map((l) => l.stat)).map((stat) => lines.find((l) => l.stat === stat)!)
  const results = checkBaselines(stored.baselines, lines, health)
  const allStats = useMemo(
    () => orderStatKeys(snapshot.items.flatMap((i) => Object.keys(i.stats)).filter((s) => s !== 'dps')),
    [snapshot],
  )
  const baselineChoices = [...(health !== undefined ? ['health'] : []), ...allStats].filter(
    (stat) => !(stat in stored.baselines),
  )
  const label = (stat: string) => (stat === 'health' ? 'Health' : statLabel(stat))

  const blocked = offHandBlocked(set, byUid)
  const current = set[activeSlot] ? byUid.get(set[activeSlot]!) : undefined
  const options = useMemo(() => {
    const list = candidates(activeSlot, snapshot.items)
    const score = (item: ItemInstance) => (rankBy ? (item.stats[rankBy] ?? 0) : (item.ilvl ?? 0))
    return list.sort((a, b) => score(b) - score(a) || b.quality - a.quality || a.name.localeCompare(b.name))
  }, [activeSlot, snapshot, rankBy])

  const changed = SET_SLOTS.filter((s) => set[s.id] !== worn[s.id]).length

  function setBaseline(stat: string, value: number | null) {
    const baselines = { ...stored.baselines }
    if (value === null) delete baselines[stat]
    else baselines[stat] = value
    setStored({ ...stored, baselines })
  }

  function saveSet() {
    const trimmed = name.trim()
    if (!trimmed) return
    const entry = { name: trimmed, set: toSaved(set, byUid) }
    setStored({ ...stored, saved: [...stored.saved.filter((s) => s.name !== trimmed), entry] })
    setName('')
    setNotice(`Saved "${trimmed}".`)
  }

  function loadSet(savedName: string) {
    const entry = stored.saved.find((s) => s.name === savedName)
    if (!entry) return
    const restored = fromSaved(entry.set, snapshot.items)
    setSet(restored.set)
    setNotice(
      restored.missing.length > 0
        ? `Loaded "${savedName}". No longer owned: ${restored.missing.join(', ')}.`
        : `Loaded "${savedName}".`,
    )
  }

  const slotButton = (slotId: string, side: 'left' | 'right' | 'bottom') => {
    const slot = SLOT.get(slotId)!
    const item = set[slotId] ? byUid.get(set[slotId]!) : undefined
    const disabled = slotId === 'offHand' && blocked
    const isChanged = set[slotId] !== worn[slotId]
    return (
      <button
        key={slotId}
        className={`doll-slot ${side}${activeSlot === slotId ? ' on' : ''}`}
        onClick={() => setActiveSlot(slotId)}
        aria-pressed={activeSlot === slotId}
      >
        <span className={`tile q${item && !disabled ? item.quality : 0}${item && !disabled ? '' : ' empty'}`}>
          {item && !disabled ? <ItemIcon item={item} /> : null}
        </span>
        <span className="doll-text">
          <span className="doll-label">
            {slot.label}
            {isChanged && <span className="changed-dot" title="Differs from what you have equipped" />}
          </span>
          <span className={`doll-name${item && !disabled ? ` q${item.quality}` : ''}`}>
            {disabled ? 'Two-hander equipped' : (item?.name ?? 'Empty')}
          </span>
        </span>
      </button>
    )
  }

  return (
    <div className="builder">
      <div className="builder-bar">
        <button className="secondary" onClick={() => setSet(worn)} disabled={changed === 0}>
          Reset to equipped
        </button>
        <span className="muted">
          {changed === 0 ? 'Matches your equipped gear' : `${changed} slot${changed === 1 ? '' : 's'} changed`}
        </span>
        <div className="toolbar-right">
          {stored.saved.length > 0 && (
            <select value="" onChange={(e) => loadSet(e.target.value)} aria-label="Load a saved set">
              <option value="">Load saved set…</option>
              {stored.saved.map((s) => (
                <option key={s.name}>{s.name}</option>
              ))}
            </select>
          )}
          <input
            className="search name-input"
            placeholder="Name this set"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && saveSet()}
            aria-label="Set name"
          />
          <button className="primary" onClick={saveSet} disabled={!name.trim()}>
            Save
          </button>
        </div>
      </div>
      {notice && <p className="result-line">{notice}</p>}

      <div className="builder-grid">
        <section className="panel doll">
          <header className="panel-head">
            <h2>{snapshot.character.name}</h2>
            <span className="muted">
              {[snapshot.character.level && `Level ${snapshot.character.level}`, snapshot.character.className]
                .filter(Boolean)
                .join(' ')}
            </span>
          </header>
          <div className="doll-columns">
            <div className="doll-column">{LEFT.map((id) => slotButton(id, 'left'))}</div>
            <div className="doll-column">{RIGHT.map((id) => slotButton(id, 'right'))}</div>
          </div>
          <div className="doll-bottom">{BOTTOM.map((id) => slotButton(id, 'bottom'))}</div>
        </section>

        <section className="panel picker">
          <header className="panel-head">
            <h2>{SLOT.get(activeSlot)!.label}</h2>
            <label className="sort-label">
              Rank by
              <select value={rankBy} onChange={(e) => setRankBy(e.target.value)}>
                <option value="">Item level</option>
                {allStats.map((stat) => (
                  <option key={stat} value={stat}>
                    {statLabel(stat)}
                  </option>
                ))}
              </select>
            </label>
          </header>
          {activeSlot === 'offHand' && blocked ? (
            <p className="muted">The main hand holds a two-handed weapon. Choose a one-handed weapon there first.</p>
          ) : (
            <ul className="options">
              {options.map((item) => {
                const chosen = set[activeSlot] === item.uid
                const elsewhere = !chosen && Object.values(set).includes(item.uid)
                const keys = orderStatKeys(Object.keys(item.stats)).slice(0, 5)
                return (
                  <li key={item.uid}>
                    <button
                      className={chosen ? 'option on' : 'option'}
                      onClick={() => setSet(assign(set, activeSlot, item))}
                      onMouseEnter={(e) => setHover({ item, anchor: e.currentTarget.getBoundingClientRect() })}
                      onMouseLeave={() => setHover(null)}
                    >
                      <span className={`tile small q${item.quality}`}>
                        <ItemIcon item={item} />
                      </span>
                      <span className="option-text">
                        <span className={`q${item.quality} option-name`}>{item.name}</span>
                        <span className="muted small">
                          {LOCATION_LABEL[item.location]}
                          {item.ilvl ? ` · iLvl ${item.ilvl}` : ''}
                          {elsewhere ? ' · in another slot' : ''}
                        </span>
                      </span>
                      <span className="option-stats">
                        {keys.map((key) => (
                          <span key={key} className={key === rankBy ? 'stat-chip ranked' : 'stat-chip'}>
                            {formatStat(item.stats[key])} {statShort(key)}
                          </span>
                        ))}
                      </span>
                      {chosen && <span className="chosen-mark">In this set</span>}
                    </button>
                  </li>
                )
              })}
              {options.length === 0 && <li className="muted">You own nothing for this slot.</li>}
              {current && (
                <li>
                  <button className="option" onClick={() => setSet(assign(set, activeSlot, null))}>
                    <span className="tile small q0 empty" />
                    <span className="option-text">
                      <span className="option-name muted">Leave this slot empty</span>
                    </span>
                  </button>
                </li>
              )}
            </ul>
          )}
        </section>

        <div className="builder-side">
          <section className="panel">
            <header className="panel-head">
              <h2>Baselines</h2>
              {results.length > 0 && (
                <span className={results.every((r) => r.met) ? 'gain' : 'loss'}>
                  {results.filter((r) => r.met).length} of {results.length} met
                </span>
              )}
            </header>
            {results.length === 0 && (
              <p className="muted small">Set a minimum for any stat and the set is checked against it as you swap gear.</p>
            )}
            {results.map((r) => (
              <div key={r.stat} className="baseline">
                <div className="baseline-top">
                  <span className="baseline-name">{label(r.stat)}</span>
                  <span className={r.met ? 'gain' : 'loss'}>
                    {formatStat(r.value)} / {' '}
                    <input
                      className="num-input"
                      type="number"
                      value={r.min}
                      onChange={(e) => setBaseline(r.stat, Number(e.target.value) || 0)}
                      aria-label={`Minimum ${label(r.stat)}`}
                    />
                  </span>
                  <button className="ghost" onClick={() => setBaseline(r.stat, null)} aria-label={`Remove ${label(r.stat)} baseline`}>
                    ✕
                  </button>
                </div>
                <div className="meter">
                  <div
                    className={r.met ? 'meter-fill met' : 'meter-fill'}
                    style={{ width: `${Math.max(0, Math.min(100, r.min > 0 ? (r.value / r.min) * 100 : 100))}%` }}
                  />
                </div>
                <div className="muted small">
                  {r.met ? `${formatStat(r.margin)} over` : `${formatStat(-r.margin)} short`}
                  {' · '}
                  {BASIS_NOTE[r.basis]}
                </div>
              </div>
            ))}
            <div className="baseline-add">
              <select value={newStat} onChange={(e) => setNewStat(e.target.value)} aria-label="Stat for new baseline">
                <option value="">Add a baseline…</option>
                {baselineChoices.map((stat) => (
                  <option key={stat} value={stat}>
                    {label(stat)}
                  </option>
                ))}
              </select>
              <button
                className="secondary"
                disabled={!newStat}
                onClick={() => {
                  const line = lines.find((l) => l.stat === newStat)
                  const start = newStat === 'health' ? (health ?? 0) : (line?.total ?? line?.gear ?? 0)
                  setBaseline(newStat, start)
                  setNewStat('')
                }}
              >
                Add
              </button>
            </div>
            {!('defense' in stored.baselines) && allStats.includes('defense') && (
              <button className="link small" onClick={() => setBaseline('defense', RULES.defenseCritImmunity.value)}>
                Use the raid tank Defense cap ({RULES.defenseCritImmunity.value})
              </button>
            )}
          </section>

          <section className="panel">
            <header className="panel-head">
              <h2>Set totals</h2>
              <span className="muted">change vs equipped</span>
            </header>
            <table className="totals">
              <tbody>
                {health !== undefined && wornHealth !== undefined && (
                  <tr>
                    <td>Health</td>
                    <td className="num">{health}</td>
                    <td className={`num ${health > wornHealth ? 'gain' : health < wornHealth ? 'loss' : 'muted'}`}>
                      {health === wornHealth ? '' : signed(health - wornHealth)}
                    </td>
                  </tr>
                )}
                {orderedLines.map((line) => (
                  <tr key={line.stat}>
                    <td>
                      {statLabel(line.stat)}
                      {line.basis !== 'sheet' && (
                        <span className="muted small" title={BASIS_HELP[line.basis]}>
                          {' '}
                          {line.basis === 'rule' ? 'from level' : 'items only'}
                        </span>
                      )}
                    </td>
                    <td className="num">{formatStat(line.total ?? line.gear)}</td>
                    <td className={`num ${line.delta > 0 ? 'gain' : line.delta < 0 ? 'loss' : 'muted'}`}>
                      {line.delta === 0 ? '' : signed(line.delta)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted small">
              Every total is item stats plus a base. The base comes from your character as the game reported it
              at export. Rows marked from level use a rule instead (Defense starts at{' '}
              {RULES.baseDefensePerLevel.value} per level, hit at {RULES.baseHit.value}) and leave out talents and
              racials. Rows marked items only have no known base yet.
              {health !== undefined && ` Health assumes ${RULES.healthPerStamina.value} per Stamina.`}
            </p>
          </section>
        </div>
      </div>

      {hover && <ItemTooltip item={hover.item} anchor={hover.anchor} equipped={current !== hover.item ? current : undefined} />}
    </div>
  )
}
