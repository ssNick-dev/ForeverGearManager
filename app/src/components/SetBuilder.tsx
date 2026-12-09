import { useEffect, useMemo, useState } from 'react'
import { RULES } from '../engine/rules'
import {
  assign, candidates, checkBaselines, equippedSet, fromSaved, itemsByUid, offHandBlocked,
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
  table: 'base stats plus items',
  sheet: 'character total from the game',
  rule: 'level base plus items',
  gear: 'items only',
} as const

const BASIS_TAG = { table: '', sheet: 'from sheet', rule: '', gear: 'items only' } as const

const BASIS_HELP = {
  table: 'Level 60 class and race base stats plus item stats.',
  sheet: "Your character's own total as the game reported it at export, adjusted for the gear you swap.",
  rule: 'Worked out from item stats with the game conversion rates, plus a base that follows from level.',
  gear: 'Sum of item stats. No base value is known for this stat at your level.',
} as const

function show(value: number, unit: string): string {
  return unit === '%' ? `${value.toFixed(2)}%` : formatStat(value)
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
  const orderedLines = orderStatKeys(lines.map((l) => l.stat)).map((stat) => lines.find((l) => l.stat === stat)!)
  const results = checkBaselines(stored.baselines, lines)
  const usesTables = lines.some((l) => l.basis === 'table')
  const allStats = useMemo(
    () => orderStatKeys(snapshot.items.flatMap((i) => Object.keys(i.stats)).filter((s) => s !== 'dps')),
    [snapshot],
  )
  const baselineChoices = orderedLines.map((l) => l.stat).filter((stat) => !(stat in stored.baselines))
  const label = statLabel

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
                    {show(r.value, r.unit)} / {' '}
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
                  {r.met ? `${show(r.margin, r.unit)} over` : `${show(-r.margin, r.unit)} short`}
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
                  setBaseline(newStat, lines.find((l) => l.stat === newStat)?.value ?? 0)
                  setNewStat('')
                }}
              >
                Add
              </button>
            </div>
            {!('defense' in stored.baselines) && (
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
                {orderedLines.map((line) => (
                  <tr key={line.stat}>
                    <td title={BASIS_HELP[line.basis]}>
                      {statLabel(line.stat)}
                      {BASIS_TAG[line.basis] && <span className="muted small"> {BASIS_TAG[line.basis]}</span>}
                    </td>
                    <td className="num">
                      {show(line.value, line.unit)}
                      {line.unit === '%' && line.gear > 0 && (
                        <span className="muted small"> ({formatStat(line.gear)} rating)</span>
                      )}
                    </td>
                    <td className={`num ${line.delta > 0 ? 'gain' : line.delta < 0 ? 'loss' : 'muted'}`}>
                      {line.delta === 0 ? '' : (line.delta > 0 ? '+' : '−') + show(Math.abs(line.delta), line.unit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted small">
              {usesTables ? (
                <>
                  Totals are level 60 base stats for your class and race plus item stats, using base stat tables
                  from <a href="https://github.com/wowsims/forever">WoWSims Forever</a>. Talents, buffs and racial
                  abilities are not modelled, except where the game's own sheet showed a difference at export.
                </>
              ) : (
                <>
                  Hit, expertise, parry, block and Defense are worked out from items with the game's own
                  conversion rates, which are the same at every level. Attributes, health, armor, crit and dodge
                  depend on a per-level base that only the game knows, so rows marked from sheet start from your
                  character's own numbers at export and move with the gear you swap.
                </>
              )}
            </p>
          </section>
        </div>
      </div>

      {hover && <ItemTooltip item={hover.item} anchor={hover.anchor} equipped={current !== hover.item ? current : undefined} />}
    </div>
  )
}
