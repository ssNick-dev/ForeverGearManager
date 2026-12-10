import { useCallback, useEffect, useMemo, useState } from 'react'
import { resolveAuras, talentTrees } from '../engine/modifiers'
import {
  assign, candidates, checkGoals, equippedSet, fromSaved, itemsByUid, offHandBlocked,
  ALL_SLOTS, SET_SLOTS, statLines, toSaved, type GearSet,
} from '../engine/sets'
import { withPlannedBuffs } from '../engine/buffPlan'
import { pointsFromTalents, treeTotal, withPlannedTalents } from '../engine/talentPlan'
import { loadBuilder, saveBuilder, type BuilderState } from '../lib/builderStore'
import { formatStat } from '../lib/format'
import { orderStatKeys, statLabel, statShort } from '../lib/stats'
import { LOCATION_LABEL, type ItemInstance, type Snapshot } from '../lib/types'
import { StatGoals } from './StatGoals'
import { ItemIcon } from './ItemTile'
import { wowheadLink } from '../lib/wowhead'
import { ItemTooltip } from './ItemTooltip'
import { Buffs } from './Buffs'
import { GameIcon } from './GameIcon'
import { Overlay } from './Overlay'
import { Talents } from './Talents'

// Laid out like the in-game character sheet: armor down the left, the rest
// down the right, weapons along the bottom.
const LEFT = ['head', 'neck', 'shoulder', 'back', 'chest', 'shirt', 'tabard', 'wrist']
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
const SLOT = new Map(ALL_SLOTS.map((s) => [s.id, s]))

const TOTALS_HELP = {
  tables:
    'Totals are level 60 base stats for your class and race plus item stats, with base stat tables from WoWSims Forever. Talent and buff amounts come from the same game data.',
  sheet:
    "Hit, expertise, parry, block and Defense are worked out from items with the game's own conversion rates, which are the same at every level. Attributes, health, armor, crit and dodge depend on a per-level base that only the game knows, so those rows start from your character's own numbers at export and move with the gear you swap.",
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
  /** The talent sheet or the buff picker, open over the page. */
  const [sheet, setSheet] = useState<'talents' | 'buffs' | null>(null)
  const closeSheet = useCallback(() => {
    // The sheets save their own choice; take it over so the totals follow.
    const saved = loadBuilder(characterKey)
    setStored((now) => ({ ...now, plannedTalents: saved.plannedTalents, plannedBuffs: saved.plannedBuffs }))
    setSheet(null)
  }, [characterKey])
  const [hover, setHover] = useState<{ item: ItemInstance; anchor: DOMRect; side: 'left' | 'right' } | null>(null)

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
  // Buffs chosen on the Buffs screen replace the ones that were up at export.
  const planned = useMemo(() => withPlannedBuffs(withTalents, stored.plannedBuffs), [withTalents, stored.plannedBuffs])
  const exported = planned.talents !== undefined || planned.auras !== undefined
  const lines = useMemo(
    () =>
      statLines(set, planned, {
        // The sheet correction stands in for talents and buffs on older exports only.
        includeSheetExtras: extras && !exported,
      }),
    [set, planned, extras, exported],
  )
  // Only buffs that change a sheet number are worth counting out loud.
  const auras = useMemo(() => resolveAuras(planned.auras).filter((a) => a.effects.length > 0), [planned])
  const trees = useMemo(() => talentTrees(snapshot.character.class), [snapshot])
  const talentPoints = useMemo(() => pointsFromTalents(snapshot.character.class, planned.talents), [snapshot, planned])
  const hasSheet = Object.keys(snapshot.sheet).length > 0
  const orderedLines = orderStatKeys(lines.map((l) => l.stat)).map((stat) => lines.find((l) => l.stat === stat)!)
  const goals = useMemo(() => stored.goals ?? [], [stored.goals])
  const results = checkGoals(goals, lines).filter((r) => r.on && r.min !== undefined)
  const usesTables = lines.some((l) => l.basis === 'table')
  const allStats = useMemo(
    () => orderStatKeys(snapshot.items.flatMap((i) => Object.keys(i.stats)).filter((s) => s !== 'dps')),
    [snapshot],
  )

  const blocked = offHandBlocked(set, byUid)
  const current = set[activeSlot] ? byUid.get(set[activeSlot]!) : undefined
  const options = useMemo(() => {
    const list = candidates(activeSlot, snapshot.items)
    const score = (item: ItemInstance) => (rankBy ? (item.stats[rankBy] ?? 0) : (item.ilvl ?? 0))
    return list.sort((a, b) => score(b) - score(a) || b.quality - a.quality || a.name.localeCompare(b.name))
  }, [activeSlot, snapshot, rankBy])

  const changed = ALL_SLOTS.filter((s) => set[s.id] !== worn[s.id]).length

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
        aria-label={slot.label}
        onMouseEnter={(e) =>
          item &&
          setHover({
            item,
            anchor: (e.currentTarget.querySelector('.tile') ?? e.currentTarget).getBoundingClientRect(),
            side: side === 'right' ? 'left' : 'right',
          })
        }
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
            !item && !disabled && <span className="doll-label">Empty</span>
          )}
        </span>
      </a>
    )
  }

  const statRow = (line: (typeof lines)[number]) => (
    <div key={line.stat} className="stat-row" data-stat={line.stat} title={BASIS_HELP[line.basis]}>
      <span className="stat-name">
        {statLabel(line.stat)}
        {BASIS_TAG[line.basis] && <span className="muted small"> {BASIS_TAG[line.basis]}</span>}
      </span>
      <span className={`stat-delta ${line.delta > 0 ? 'gain' : line.delta < 0 ? 'loss' : ''}`}>
        {line.delta === 0 ? '' : (line.delta > 0 ? '+' : '−') + show(Math.abs(line.delta), line.unit)}
      </span>
      <span className={`stat-value${line.delta > 0 ? ' gain' : line.delta < 0 ? ' loss' : ''}`}>
        {show(line.value, line.unit)}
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
        <button className="secondary" onClick={() => setSet(worn)} disabled={changed === 0}>
          Reset to equipped
        </button>
        <span className="muted bar-status">
          {changed === 0 ? '' : `${changed} slot${changed === 1 ? '' : 's'} changed`}
        </span>
        {results.length > 0 && (
          <span className={short === 0 ? 'fact met' : 'fact short'}>
            Minimums{' '}
            <strong>
              {results.length - short} of {results.length} met
            </strong>
          </span>
        )}
        {notice && <span className="muted bar-notice">{notice}</span>}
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

      <div className="builder-grid">
        <section className="sheet">
          <div className="sheet-body">
            <div className="sheet-doll">
              <div className="doll-column">{LEFT.map((id) => slotButton(id, 'left'))}</div>
              <div className="sheet-center">
                {averageLevel !== undefined && (
                  <div className="sheet-ilvl" title="Average item level of this set">
                    <span className="sheet-ilvl-value">{averageLevel.toFixed(1)}</span>
                    <span className="sheet-ilvl-label">Item level</span>
                  </div>
                )}
                <div className="doll-weapons">{WEAPONS.map((id) => slotButton(id, 'bottom'))}</div>
              </div>
              <div className="doll-column">{RIGHT.map((id) => slotButton(id, 'right'))}</div>
            </div>

            <aside className="stat-panel" aria-label="Character stats">
              {/* Always there, so the panel does not jump when the first slot changes. */}
              <p className="stat-legend" style={{ visibility: changed > 0 ? 'visible' : 'hidden' }}>
                <span className="gain">+</span> <span className="loss">−</span> change from your equipped set
              </p>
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
            </aside>
          </div>

          <div className="sheet-foot">
            {usesTables && !exported && hasSheet && (
              <>
                <p className="notice small">
                  This export has no talents or buffs. Update the addon and export again, or pick them under Specialization and
                  Buffs below.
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
{!usesTables && (
              <p className="sheet-counted small">
                Rows marked from sheet start from your character's own numbers at export{' '}
                <span className="hint" title={TOTALS_HELP.sheet}>
                  ?
                </span>
              </p>
            )}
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
                      onMouseEnter={(e) => setHover({ item, anchor: e.currentTarget.getBoundingClientRect(), side: 'right' })}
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


          <StatGoals goals={goals} lines={lines} choices={orderedLines.map((l) => l.stat)} onChange={(next) => setStored({ ...stored, goals: next })} />

        </div>
      </div>

      <div className="char-sections">
        <section className="char-section">
          <h2>
            Specialization{' '}
            <span className="hint" title={TOTALS_HELP.tables}>
              ?
            </span>
            {stored.plannedTalents !== undefined && snapshot.talents !== undefined && (
              <button type="button" className="link char-reset" onClick={() => setStored({ ...stored, plannedTalents: undefined })}>
                Use talents from export
              </button>
            )}
          </h2>
          <div className="spec-cards">
            {trees.map((tree, index) => {
              const points = treeTotal(talentPoints, index)
              // The talent at the bottom of a tree carries the icon the game shows for it.
              const deepest = tree.talents.reduce((a, b) => (b.r > a.r ? b : a), tree.talents[0])
              return (
                <button key={tree.name} type="button" className={points > 0 ? 'spec-card on' : 'spec-card'} onClick={() => setSheet('talents')}>
                  <span className="spec-icon">{deepest?.i && <GameIcon name={deepest.i} size={44} large />}</span>
                  <span className="spec-text">
                    <span className="spec-name">{tree.name}</span>
                    <span className="spec-points">
                      {points} {points === 1 ? 'point' : 'points'} spent
                    </span>
                  </span>
                  <span className="spec-more">View talent details ›</span>
                </button>
              )
            })}
            {trees.length === 0 && <p className="muted small">No talent data for this class.</p>}
          </div>
        </section>
        <section className="char-section">
          <h2>
            Buffs
            {stored.plannedBuffs !== undefined && snapshot.auras !== undefined && (
              <button type="button" className="link char-reset" onClick={() => setStored({ ...stored, plannedBuffs: undefined })}>
                Use buffs at export
              </button>
            )}
          </h2>
          <div className="spec-cards">
            <button type="button" className={auras.length > 0 ? 'spec-card on' : 'spec-card'} onClick={() => setSheet('buffs')}>
              <span className="spec-icon spec-count">{auras.length}</span>
              <span className="spec-text">
                <span className="spec-name">{auras.length === 1 ? 'Buff counted' : 'Buffs counted'}</span>
                <span className="spec-points buffs-names">{auras.length === 0 ? 'None' : auras.map((a) => a.name).join(', ')}</span>
              </span>
              <span className="spec-more">Change buffs ›</span>
            </button>
          </div>
        </section>
      </div>

      {sheet === 'talents' && (
        <Overlay title="Talents" onClose={closeSheet}>
          <Talents snapshot={snapshot} />
        </Overlay>
      )}
      {sheet === 'buffs' && (
        <Overlay title="Buffs" onClose={closeSheet}>
          <Buffs snapshot={snapshot} />
        </Overlay>
      )}

      {hover && <ItemTooltip item={hover.item} anchor={hover.anchor} side={hover.side} equipped={picking && current !== hover.item && candidates(activeSlot, [hover.item]).length > 0 ? current : undefined} />}
    </div>
  )
}
