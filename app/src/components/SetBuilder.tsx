import { useEffect, useMemo, useState } from 'react'
import { hasTalentData, resolveAuras, resolveTalents, talentSummary } from '../engine/modifiers'
import { RULES } from '../engine/rules'
import {
  assign, candidates, checkBaselines, equippedSet, fromSaved, itemsByUid, offHandBlocked,
  SET_SLOTS, statLines, toSaved, type GearSet,
} from '../engine/sets'
import { withPlannedBuffs } from '../engine/buffPlan'
import { withPlannedTalents } from '../engine/talentPlan'
import { loadBuilder, saveBuilder, type BuilderState } from '../lib/builderStore'
import { formatStat } from '../lib/format'
import { orderStatKeys, statLabel, statShort } from '../lib/stats'
import { LOCATION_LABEL, type ItemInstance, type Snapshot } from '../lib/types'
import { ItemIcon } from './ItemTile'
import { wowheadLink } from '../lib/wowhead'
import { ItemTooltip } from './ItemTooltip'

// Laid out like the in-game character sheet: armor down the left, the rest
// down the right, weapons along the bottom.
const LEFT = ['head', 'neck', 'shoulder', 'back', 'chest', 'wrist']
const RIGHT = ['hands', 'waist', 'legs', 'feet', 'finger1', 'finger2', 'trinket1', 'trinket2']
const WEAPONS = ['mainHand', 'offHand', 'ranged']
const ENCHANTABLE = new Set(['head', 'neck', 'shoulder', 'back', 'chest', 'wrist', 'hands', 'legs', 'feet', 'mainHand', 'offHand'])

// Stat panel sections, named and ordered as the game does.
const GROUPS: { title: string; stats: string[] }[] = [
  { title: 'General', stats: ['health'] },
  { title: 'Primary Attributes', stats: ['strength', 'agility', 'stamina', 'intellect', 'spirit'] },
  { title: 'Weapons', stats: ['attackPower'] },
  { title: 'Modifiers', stats: ['hit', 'crit', 'expertise'] },
  { title: 'Defense', stats: ['defense', 'dodge', 'block', 'parry', 'armor', 'blockValue'] },
]
const GROUPED = new Set(GROUPS.flatMap((g) => g.stats))
const HEADLINE = ['health', 'armor', 'defense', 'hit']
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

/** The enchant named on the item's tooltip, if it has one. */
function enchantOf(item: ItemInstance): string | undefined {
  for (const line of item.tip ?? []) {
    const match = line.match(/^Enchanted:\s*(.+)$/i)
    if (match) return match[1]
  }
  return undefined
}

function canEnchant(slotId: string, item: ItemInstance): boolean {
  if (slotId === 'offHand') return item.slot === 'Shield' || item.slot === 'One-Hand'
  return ENCHANTABLE.has(slotId)
}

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
  // The list of owned items slides in when a slot is picked.
  const [picking, setPicking] = useState(false)
  const [rankBy, setRankBy] = useState('')
  const [name, setName] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [newStat, setNewStat] = useState('')
  const [hover, setHover] = useState<{ item: ItemInstance; anchor: DOMRect } | null>(null)

  // Persist the working set and baselines as they change.
  useEffect(() => {
    saveBuilder(characterKey, { ...stored, current: toSaved(set, byUid) })
  }, [characterKey, stored, set, byUid])

  useEffect(() => {
    if (!picking) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPicking(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [picking])

  const extras = stored.includeSheetExtras ?? false
  // A build made on the Talents screen replaces the exported talents.
  const withTalents = useMemo(() => withPlannedTalents(snapshot, stored.plannedTalents), [snapshot, stored.plannedTalents])
  const isPlan = withTalents !== snapshot
  // Buffs chosen on the Buffs screen replace the ones that were up at export.
  const planned = useMemo(() => withPlannedBuffs(withTalents, stored.plannedBuffs), [withTalents, stored.plannedBuffs])
  const buffsChosen = planned !== withTalents
  const exported = planned.talents !== undefined || planned.auras !== undefined
  const useTalents = stored.talents !== false
  const useBuffs = stored.buffs !== false
  const disabledAuras = useMemo(() => stored.disabledAuras ?? [], [stored.disabledAuras])
  const lines = useMemo(
    () =>
      statLines(set, planned, {
        // The sheet correction stands in for talents and buffs on older exports only.
        includeSheetExtras: extras && !exported,
        talents: useTalents,
        buffs: useBuffs,
        disabledAuras,
      }),
    [set, planned, extras, exported, useTalents, useBuffs, disabledAuras],
  )
  const talents = useMemo(() => {
    const mainHand = set.mainHand ? byUid.get(set.mainHand) : undefined
    const offHand = set.offHand ? byUid.get(set.offHand) : undefined
    return resolveTalents(snapshot.character.class, planned.talents, {
      mainHand,
      shield: offHand?.slot === 'Shield' && mainHand?.slot !== 'Two-Hand',
    })
  }, [set, byUid, snapshot, planned])
  const auras = useMemo(() => resolveAuras(planned.auras), [planned])
  const countedTalents = talents.filter((t) => t.effects.length > 0)
  const toggleAura = (id: number) =>
    setStored({
      ...stored,
      disabledAuras: disabledAuras.includes(id) ? disabledAuras.filter((x) => x !== id) : [...disabledAuras, id],
    })
  const hasSheet = Object.keys(snapshot.sheet).length > 0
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
    const disabled = slotId === 'offHand' && blocked
    const item = !disabled && set[slotId] ? byUid.get(set[slotId]!) : undefined
    const isChanged = set[slotId] !== worn[slotId]
    const enchant = item && enchantOf(item)
    return (
      <a
        key={slotId}
        role="button"
        className={`doll-slot ${side}${picking && activeSlot === slotId ? ' on' : ''}`}
        {...(item ? wowheadLink(item.itemId, item.link) : { href: '#' })}
        onClick={(e) => {
          // A plain click picks the slot; Ctrl or middle click opens Wowhead.
          if (e.ctrlKey || e.metaKey || e.shiftKey) return
          e.preventDefault()
          setActiveSlot(slotId)
          setPicking(true)
        }}
        target="_blank"
        rel="noreferrer"
        aria-pressed={picking && activeSlot === slotId}
        title={slot.label}
        onMouseEnter={(e) => item && setHover({ item, anchor: e.currentTarget.getBoundingClientRect() })}
        onMouseLeave={() => setHover(null)}
      >
        <span className={`tile q${item ? item.quality : 0}${item ? '' : ' empty'}`}>
          {item ? <ItemIcon item={item} /> : null}
          {isChanged && <span className="changed-dot" title="Differs from what you have equipped" />}
        </span>
        <span className="doll-text">
          <span className={`doll-name${item ? ` q${item.quality}` : ''}`}>
            {disabled ? 'Two-hander equipped' : (item?.name ?? `No ${slot.label.toLowerCase()}`)}
          </span>
          {enchant ? (
            <span className="doll-enchant">{enchant}</span>
          ) : item && canEnchant(slotId, item) ? (
            <span className="doll-enchant none">No enchant</span>
          ) : (
            <span className="doll-label">{slot.label}</span>
          )}
        </span>
      </a>
    )
  }

  const statRow = (line: (typeof lines)[number]) => (
    <div key={line.stat} className="stat-row" title={BASIS_HELP[line.basis]}>
      <span className="stat-name">
        {statLabel(line.stat)}
        {BASIS_TAG[line.basis] && <span className="muted small"> {BASIS_TAG[line.basis]}</span>}
      </span>
      <span className={`stat-value${line.delta > 0 ? ' gain' : line.delta < 0 ? ' loss' : ''}`}>
        {show(line.value, line.unit)}
      </span>
      <span className={`stat-delta ${line.delta > 0 ? 'gain' : line.delta < 0 ? 'loss' : ''}`}>
        {line.delta === 0 ? '' : (line.delta > 0 ? '+' : '−') + show(Math.abs(line.delta), line.unit)}
      </span>
    </div>
  )
  const lineFor = (stat: string) => lines.find((l) => l.stat === stat)
  const otherLines = orderedLines.filter((l) => !GROUPED.has(l.stat))
  const levels = SET_SLOTS.map((slot) => (set[slot.id] ? byUid.get(set[slot.id]!)?.ilvl : undefined)).filter(
    (level) => level !== undefined,
  )
  const averageLevel = levels.length > 0 ? levels.reduce((sum, level) => sum + level, 0) / levels.length : undefined
  const short = results.filter((r) => !r.met).length

  return (
    <div className={picking ? 'builder picking' : 'builder'}>
      <div className="builder-bar">
        {averageLevel !== undefined && (
          <span className="fact" title="Average item level of this set">
            Item level <strong>{averageLevel.toFixed(1)}</strong>
          </span>
        )}
        {results.length > 0 && (
          <span className={short === 0 ? 'fact met' : 'fact short'}>
            Baselines{' '}
            <strong>
              {results.length - short} of {results.length} met
            </strong>
          </span>
        )}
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
        <section className="sheet">
          <div className="sheet-body">
            <div className="sheet-doll">
              <div className="doll-column">{LEFT.map((id) => slotButton(id, 'left'))}</div>
              <div className="sheet-center">
                {HEADLINE.map((stat) => {
                  const line = lineFor(stat)
                  if (!line) return null
                  return (
                    <div key={stat} className={`headline ${stat}`} title={BASIS_HELP[line.basis]}>
                      <span className="headline-mark" aria-hidden="true" />
                      <span className="headline-text">
                        <span className="headline-label">{statLabel(stat)}</span>
                        <span className="headline-value">{show(line.value, line.unit)}</span>
                      </span>
                      {line.delta !== 0 && (
                        <span className={line.delta > 0 ? 'gain small' : 'loss small'}>
                          {(line.delta > 0 ? '+' : '−') + show(Math.abs(line.delta), line.unit)}
                        </span>
                      )}
                    </div>
                  )
                })}
                <div className="doll-weapons">{WEAPONS.map((id) => slotButton(id, 'bottom'))}</div>
              </div>
              <div className="doll-column">{RIGHT.map((id) => slotButton(id, 'right'))}</div>
            </div>

            <div className="sheet-stats">
              {[...GROUPS, { title: 'Other', stats: otherLines.map((l) => l.stat) }].map((group) => {
                const rows = group.stats.map(lineFor).filter((l) => l !== undefined)
                if (rows.length === 0) return null
                return (
                  <div key={group.title} className="stat-group">
                    <h3>{group.title}</h3>
                    {rows.map(statRow)}
                  </div>
                )
              })}
            </div>
          </div>

          <div className="sheet-foot">
            {usesTables && exported && (
              <div className="extras">
                <div className="extras-block">
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={useTalents}
                      disabled={planned.talents === undefined}
                      onChange={(e) => setStored({ ...stored, talents: e.target.checked })}
                    />
                    {isPlan ? 'Planned talents' : 'Talents'}{' '}
                    <span className="muted">
                      {planned.talents === undefined
                        ? 'could not be read from the game'
                        : talentSummary(snapshot.character.class, planned.talents)}
                    </span>
                  </label>
                  {planned.talents !== undefined && !hasTalentData(snapshot.character.class) && (
                    <p className="muted small">No talent data for this class yet.</p>
                  )}
                  {countedTalents.length > 0 && (
                    <ul className={useTalents ? 'extras-list' : 'extras-list off'}>
                      {countedTalents.map((t) => (
                        <li key={`${t.tree}.${t.name}`} className={t.inactive ? 'off' : ''}>
                          <span>
                            {t.name} {t.rank}/{t.max}
                          </span>
                          <span className="muted">{t.inactive ? t.inactive : t.effects.join(', ')}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {planned.talents !== undefined && hasTalentData(snapshot.character.class) && (
                    <p className="muted small">
                      {countedTalents.length === 0 ? 'None of your talents change these numbers. ' : ''}
                      Talents that only change abilities are not listed.
                    </p>
                  )}
                </div>
                <div className="extras-block">
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={useBuffs}
                      disabled={auras.length === 0}
                      onChange={(e) => setStored({ ...stored, buffs: e.target.checked })}
                    />
                    {buffsChosen ? 'Chosen buffs' : 'Buffs at export'} <span className="muted">{auras.length === 0 ? 'none' : auras.length}</span>
                  </label>
                  {auras.length > 0 && (
                    <ul className={useBuffs ? 'extras-list' : 'extras-list off'}>
                      {auras.map((a, i) => {
                        const id = a.id
                        const on = id === undefined || !disabledAuras.includes(id)
                        return (
                          <li key={`${id ?? a.name}.${i}`} className={on && a.source !== 'none' ? '' : 'off'}>
                            <label className="check-label">
                              <input
                                type="checkbox"
                                checked={on && a.source !== 'none'}
                                disabled={!useBuffs || a.source === 'none' || id === undefined}
                                onChange={() => id !== undefined && toggleAura(id)}
                              />
                              {a.name}
                            </label>
                            <span className="muted">
                              {a.source === 'none'
                                ? 'no effect on these numbers known'
                                : a.effects.join(', ') + (a.source === 'observed' ? ' (measured in game)' : '')}
                            </span>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              </div>
            )}
            {usesTables && !exported && hasSheet && (
              <>
                <p className="notice small">
                  This export has no talents or buffs. Update the addon to 0.1.4 and export again to have them
                  counted one by one.
                </p>
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={extras}
                    onChange={(e) => setStored({ ...stored, includeSheetExtras: e.target.checked })}
                  />
                  Add talents and buffs seen in game at export
                </label>
              </>
            )}
            <p className="muted small">
              {usesTables ? (
                <>
                  Totals are level 60 base stats for your class and race plus item stats, with base stat tables
                  from <a href="https://github.com/wowsims/forever">WoWSims Forever</a>. Talent and buff amounts
                  come from the same game data. Untick a buff to plan without it.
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
          </div>
        </section>

        <div className="builder-side">
          <section className="panel picker" aria-hidden={!picking}>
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
          <button className="ghost picker-close" onClick={() => setPicking(false)} aria-label="Close the item list">
            ✕
          </button>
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
                    <a
                      role="button"
                      className={chosen ? 'option on' : 'option'}
                      {...wowheadLink(item.itemId, item.link)}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => {
                        if (e.ctrlKey || e.metaKey || e.shiftKey) return
                        e.preventDefault()
                        setSet(assign(set, activeSlot, item))
                      }}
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
                    </a>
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

        </div>
      </div>

      {hover && <ItemTooltip item={hover.item} anchor={hover.anchor} equipped={picking && current !== hover.item && candidates(activeSlot, [hover.item]).length > 0 ? current : undefined} />}
    </div>
  )
}
