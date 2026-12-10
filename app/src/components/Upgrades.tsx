import { useEffect, useMemo, useState } from 'react'
import { Menu } from './Menu'
import { equippedSet, itemsByUid } from '../engine/sets'
import { findUpgrades, goalsFor, scoreStats, UPGRADE_SLOTS, unusable, WEIGHTS_SOURCE, type Weights } from '../engine/upgrades'
import { formatStat } from '../lib/format'
import { dbIconUrl, loadItemDb, type DbItem, type ItemDb, type SourceKind } from '../lib/itemdb'
import { orderStatKeys, statLabel, statShort } from '../lib/stats'
import type { ItemInstance, Snapshot } from '../lib/types'
import { HoverTip, type Tip, type TipLine } from './HoverTip'

const SOURCES: { id: SourceKind | 'unknown'; label: string }[] = [
  { id: 'drop', label: 'Drops' },
  { id: 'quest', label: 'Quests' },
  { id: 'crafted', label: 'Crafted' },
  { id: 'vendor', label: 'Vendors' },
  { id: 'rep', label: 'Reputation' },
  { id: 'pvp', label: 'PvP' },
  { id: 'unknown', label: 'Unknown source' },
]
const SOURCE_LABEL: Record<string, string> = {
  drop: 'Drop', quest: 'Quest', crafted: 'Crafted', vendor: 'Vendor', rep: 'Reputation', pvp: 'PvP',
}
const WEIGHT_STATS = [
  'stamina', 'strength', 'agility', 'armor', 'defense', 'dodge', 'parry', 'block', 'blockValue',
  'hit', 'crit', 'expertise', 'attackPower', 'dps', 'offHandDps', 'rangedDps', 'health', 'intellect', 'spirit',
]
const WEIGHT_LABEL: Record<string, string> = {
  dps: 'Main hand weapon DPS', offHandDps: 'Off hand weapon DPS', rangedDps: 'Ranged weapon DPS',
}

interface Stored {
  goal: string
  custom: Weights
  hideOwned: boolean
  showUnusable: boolean
  phase2: boolean
  upgradesOnly: boolean
  sources: string[]
}
const DEFAULTS: Stored = {
  goal: '', custom: {}, hideOwned: true, showUnusable: false, phase2: false, upgradesOnly: true,
  sources: SOURCES.map((s) => s.id),
}
const storeKey = (characterKey: string) => `wim.upgrades.v1.${characterKey}`

function load(characterKey: string): Stored {
  try {
    const parsed = JSON.parse(localStorage.getItem(storeKey(characterKey)) ?? 'null')
    if (parsed && typeof parsed === 'object') return { ...DEFAULTS, ...parsed }
  } catch {
    // Unreadable or blocked storage: start from the defaults.
  }
  return DEFAULTS
}

function Icon({ item }: { item: DbItem }) {
  const [broken, setBroken] = useState(false)
  if (!item.i || broken) return <span className="icon-fallback">{item.s.slice(0, 2)}</span>
  return <img className="icon-img" src={dbIconUrl(item.i)} alt="" loading="lazy" onError={() => setBroken(true)} />
}

/** Best items the character does not own, slot by slot, for a chosen goal. */
export function Upgrades({ snapshot }: { snapshot: Snapshot }) {
  const characterKey = snapshot.character.key
  const [db, setDb] = useState<ItemDb | null>(null)
  const [failed, setFailed] = useState(false)
  const [stored, setStored] = useState<Stored>(() => load(characterKey))
  /** One slot, or every slot at once with its best few items. */
  const [slotId, setSlotId] = useState('all')
  const [editing, setEditing] = useState(false)
  const [tip, setTip] = useState<Tip | null>(null)

  useEffect(() => {
    let live = true
    loadItemDb().then((d) => live && setDb(d), () => live && setFailed(true))
    return () => {
      live = false
    }
  }, [])
  useEffect(() => {
    try {
      localStorage.setItem(storeKey(characterKey), JSON.stringify(stored))
    } catch {
      // Storage blocked: the choices still hold for this visit.
    }
  }, [characterKey, stored])

  const goals = useMemo(() => goalsFor(snapshot.character.class), [snapshot])
  // Protection first for a class that has it, since tanking is what this tool started for.
  const fallback = goals.find((g) => g.id === 'protection.pre-bis-balanced') ?? goals[0]
  const goal = stored.goal === 'custom' ? undefined : goals.find((g) => g.id === stored.goal) ?? fallback
  const weights = goal ? goal.weights : stored.custom
  const hasWeights = Object.values(weights).some((v) => v > 0)
  const options = useMemo(
    () => ({
      includeOwned: !stored.hideOwned,
      includeUnusable: stored.showUnusable,
      maxPhase: stored.phase2 ? 99 : 1,
      sources: new Set(stored.sources),
    }),
    [stored],
  )
  const perSlot = useMemo(() => {
    if (!db) return new Map<string, ReturnType<typeof findUpgrades>>()
    return new Map(UPGRADE_SLOTS.map((s) => [s.id, findUpgrades(snapshot, db.items, s.id, weights, options)]))
  }, [db, snapshot, weights, options])

  const worn = useMemo(() => {
    const byUid = itemsByUid(snapshot.items)
    const set = equippedSet(snapshot)
    return (setSlot: string) => (set[setSlot] ? byUid.get(set[setSlot]!) : undefined)
  }, [snapshot])

  if (failed) {
    return (
      <section className="panel">
        <h2>Upgrades</h2>
        <p className="warn-text">The item database could not be loaded. Reload the page to try again.</p>
      </section>
    )
  }

  const everySlot = slotId === 'all'
  const listFor = (id: string) => (perSlot.get(id)?.list ?? []).filter((u) => !stored.upgradesOnly || u.gain > 0)
  const groups = everySlot
    ? UPGRADE_SLOTS.map((s) => ({ slot: s, rows: listFor(s.id).slice(0, OVERVIEW_ROWS) })).filter((g) => g.rows.length > 0)
    : [{ slot: UPGRADE_SLOTS.find((s) => s.id === slotId)!, rows: listFor(slotId) }]
  const slot = groups[0]?.slot ?? UPGRADE_SLOTS[0]
  const shown = groups.flatMap((g) => g.rows)
  const toggleSource = (id: string) =>
    setStored({
      ...stored,
      sources: stored.sources.includes(id) ? stored.sources.filter((s) => s !== id) : [...stored.sources, id],
    })
  const setWeight = (stat: string, value: number) => {
    const next = { ...weights, [stat]: value }
    if (!value) delete next[stat]
    // Editing a published preset starts a personal copy; the preset itself never changes.
    setStored({ ...stored, goal: 'custom', custom: next })
  }

  return (
    <div className="upgrades">
      <section className="panel">
        <div className="upgrade-bar">
          <h2
            title={`The best items you do not own for each slot, compared with what you are wearing.${
              db ? ` ${db.items.length.toLocaleString()} items from the WoW Forever game data.` : ''
            }`}
          >
            Upgrades
          </h2>
          <label className="sort-label">
            Optimize for
            <select
              value={stored.goal === 'custom' ? 'custom' : (goal?.id ?? '')}
              onChange={(e) => {
                setStored({ ...stored, goal: e.target.value })
                if (e.target.value === 'custom') setEditing(true)
              }}
            >
              {goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.spec}: {g.label.replace(/^Pre-BiS - /, '')}
                </option>
              ))}
              <option value="custom">My own weights</option>
            </select>
          </label>
          <Menu
            label={
              stored.sources.length === SOURCES.length
                ? 'All sources'
                : `${stored.sources.length} of ${SOURCES.length} sources`
            }
          >
            {SOURCES.map((s) => (
              <label key={s.id} className="check-label">
                <input type="checkbox" checked={stored.sources.includes(s.id)} onChange={() => toggleSource(s.id)} />
                {s.label}
              </label>
            ))}
          </Menu>
          <Menu label="Show">
            <label className="check-label">
              <input type="checkbox" checked={stored.upgradesOnly} onChange={(e) => setStored({ ...stored, upgradesOnly: e.target.checked })} />
              Upgrades only
            </label>
            <label className="check-label">
              <input type="checkbox" checked={stored.hideOwned} onChange={(e) => setStored({ ...stored, hideOwned: e.target.checked })} />
              Hide items I own
            </label>
            <label className="check-label">
              <input type="checkbox" checked={stored.phase2} onChange={(e) => setStored({ ...stored, phase2: e.target.checked })} />
              Include phase 2 items
            </label>
            <label className="check-label">
              <input type="checkbox" checked={stored.showUnusable} onChange={(e) => setStored({ ...stored, showUnusable: e.target.checked })} />
              Show items my class cannot use
            </label>
          </Menu>
          <button className="link" onClick={() => setEditing(!editing)}>
            {editing ? 'Hide weights' : 'Show weights'}
          </button>
        </div>

        {editing && (
          <div className="weights">
            <p className="muted small">
              Points of score per point of each stat. Hit, crit, expertise, dodge, parry and block count rating
              points, as items carry them.{' '}
              {goal ? (
                <>
                  These are the weights WoWSims Forever measured with its simulator for {goal.spec},{' '}
                  {goal.label} ({WEIGHTS_SOURCE}), unchanged. They hold for that gear level and its talents;
                  hit and expertise are worth what they are worth around the caps that build sits at. Change a
                  number to start your own set.
                </>
              ) : (
                <>These are your own weights, kept in this browser. Nothing here is filled in for you.</>
              )}
            </p>
            <div className="weight-grid">
              {WEIGHT_STATS.map((stat) => (
                <label key={stat} className="weight">
                  <span>{WEIGHT_LABEL[stat] ?? statLabel(stat)}</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    value={weights[stat] ?? 0}
                    onChange={(e) => setWeight(stat, Number(e.target.value) || 0)}
                  />
                </label>
              ))}
            </div>
          </div>
        )}
      </section>

      <div className="upgrades-body">
        <section className="panel upgrade-slots">
          <button className={everySlot ? 'slot-row on' : 'slot-row'} onClick={() => setSlotId('all')}>
            <span>All slots</span>
            <span className="muted">best {OVERVIEW_ROWS} each</span>
          </button>
          {UPGRADE_SLOTS.map((s) => {
            const best = perSlot.get(s.id)?.list[0]
            const gain = best && best.gain > 0 ? best.gain : 0
            return (
              <button key={s.id} className={s.id === slotId ? 'slot-row on' : 'slot-row'} onClick={() => setSlotId(s.id)}>
                <span>{s.label}</span>
                <span className={gain ? 'good-text' : 'muted'}>{!db ? '' : gain ? `+${formatStat(gain)}` : 'no upgrade'}</span>
              </button>
            )
          })}
        </section>

        <section className="panel upgrade-list">
          <h3>{everySlot ? 'Best upgrades for every slot' : slot.label}</h3>
          {!everySlot && (
            <p className="muted small">
              <Wearing slot={slot} worn={worn} weights={weights} />
            </p>
          )}
          {!hasWeights ? (
            <p className="muted">
              {goals.length === 0 && stored.goal !== 'custom'
                ? 'WoWSims Forever publishes no stat weights for this class yet, so there is nothing to rank by. Choose My own weights and enter yours.'
                : 'Enter at least one weight above to rank items.'}
            </p>
          ) : !db ? (
            <p className="muted">Loading the item database…</p>
          ) : shown.length === 0 ? (
            <p className="muted">
              Nothing in the database beats what you wear here for this goal with these filters.
            </p>
          ) : (
            <table className="plain upgrade-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Score</th>
                  <th className="num">Gain</th>
                  <th>Change against worn</th>
                  <th>Where to get it</th>
                </tr>
              </thead>
              {groups.map((group) => (
              <tbody key={group.slot.id}>
                {everySlot && (
                  <tr className="upgrade-group">
                    <th colSpan={5}>
                      <button type="button" className="link" onClick={() => setSlotId(group.slot.id)}>
                        {group.slot.label}
                      </button>
                      <span className="muted small"> <Wearing slot={group.slot} worn={worn} weights={weights} /></span>
                    </th>
                  </tr>
                )}
                {group.rows.map((u) => {
                  const slotId = group.slot.id
                  const blocked = stored.showUnusable ? unusable(u.item, snapshot, slotId) : undefined
                  const order = orderStatKeys(u.changes.map(([s]) => s))
                  return (
                    <tr key={u.item.id} className={blocked ? 'dim' : ''}>
                      <td>
                        <a
                          className={`upgrade-item q${u.item.q}`}
                          href={`https://www.wowhead.com/forever/item=${u.item.id}`}
                          target="_blank"
                          rel="noreferrer"
                          onMouseEnter={(e) =>
                            setTip(dbItemTip(u.item, (e.currentTarget.querySelector('.mini-tile') ?? e.currentTarget).getBoundingClientRect(), blocked))
                          }
                          onMouseLeave={() => setTip(null)}
                        >
                          <span className="mini-tile">
                            <Icon item={u.item} />
                          </span>
                          <span>
                            <span className="qname">{u.item.n}</span>
                            <span className="muted small upgrade-sub">
                              Item level {u.item.l}
                              {u.item.w && u.item.w !== 'Held' ? ` · ${u.item.s === 'Two-Hand' ? 'Two-hand ' : ''}${u.item.w}` : ''}
                              {u.item.ph ? ` · phase ${u.item.ph}` : ''}
                              {u.owned ? ' · owned' : ''}
                              {blocked ? ` · ${blocked}` : ''}
                              {u.item.sfx ? ' · plus a random enchantment' : ''}
                              {u.item.fx ? ' · has an effect the score leaves out' : ''}
                            </span>
                          </span>
                        </a>
                      </td>
                      <td className="num">{formatStat(u.score)}</td>
                      <td className={u.gain > 0 ? 'num good-text' : 'num bad-text'}>
                        {u.gain > 0 ? '+' : ''}
                        {formatStat(u.gain)}
                      </td>
                      <td className="small">
                        {order.map((stat) => {
                          const diff = u.changes.find(([s]) => s === stat)![1]
                          return (
                            <span key={stat} className={diff > 0 ? 'delta good-text' : 'delta bad-text'}>
                              {diff > 0 ? '+' : ''}
                              {formatStat(diff)} {statShort(stat)}
                            </span>
                          )
                        })}
                      </td>
                      <td className="small">
                        {(u.item.src ?? []).slice(0, 3).map(([kind, text], i) => (
                          <div key={i}>
                            <span className="muted">{SOURCE_LABEL[kind]}:</span> {text}
                          </div>
                        ))}
                        {(u.item.src?.length ?? 0) > 3 && <div className="muted">and {u.item.src!.length - 3} more</div>}
                        {!u.item.src && <span className="muted">Not listed in the game data</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              ))}
            </table>
          )}
          <p className="muted small">
            Scores add up item stats only. Enchants, set bonuses and proc or use effects are not counted. Item data
            and stat weights are from <a href="https://github.com/wowsims/forever">WoWSims Forever</a> ({db?.source ?? 'loading'}).
          </p>
        </section>
      </div>
      {tip && <HoverTip tip={tip} />}
    </div>
  )
}

/** Items shown per slot when every slot is listed. */
const OVERVIEW_ROWS = 3

function Wearing({ slot, worn, weights }: { slot: (typeof UPGRADE_SLOTS)[number]; worn: (setSlot: string) => ItemInstance | undefined; weights: Weights }) {
  return (
    <>
      {slot.setSlots.map((setSlot) => {
        const item = worn(setSlot)
        return (
          <span key={setSlot} className="wearing">
            Wearing{' '}
            {item ? (
              <>
                <span className={`q${item.quality} qname`}>{item.name}</span> (score {formatStat(scoreStats(item.stats, weights, slot.id))})
              </>
            ) : (
              'nothing'
            )}
            .{' '}
          </span>
        )
      })}
      {slot.setSlots.length > 1 && 'Gains are against the weaker of the two.'}
    </>
  )
}

const ARMOR_TYPES = ['', 'Cloth', 'Leather', 'Mail', 'Plate']
const QUALITY = ['Poor', 'Common', 'Uncommon', 'Rare', 'Epic', 'Legendary']

/** A tooltip for an item from the database, built from what the database holds about it. */
function dbItemTip(item: DbItem, anchor: DOMRect, blocked: string | undefined): Tip {
  const lines: TipLine[] = []
  if (item.u) lines.push({ text: 'Unique' })
  const kind = item.w && item.w !== 'Held' ? item.w : item.a ? ARMOR_TYPES[item.a] : undefined
  lines.push({ text: item.s, right: kind })
  if (item.d) lines.push({ text: `${item.d[0]} - ${item.d[1]} Damage`, right: item.sp ? `Speed ${item.sp.toFixed(2)}` : undefined })
  for (const stat of orderStatKeys(Object.keys(item.st))) {
    const value = item.st[stat]
    if (stat === 'dps') lines.push({ text: `(${value.toFixed(1)} damage per second)` })
    else if (stat === 'armor') lines.push({ text: `${formatStat(value)} Armor` })
    else lines.push({ text: `${value > 0 ? '+' : ''}${formatStat(value)} ${statLabel(stat)}` })
  }
  if (item.c) lines.push({ text: `Classes: ${item.c.map((c) => c[0] + c.slice(1).toLowerCase()).join(', ')}` })
  if (item.r) lines.push({ text: `Requires Level ${item.r}` })
  if (item.set) lines.push({ text: item.set, tone: 'effect' })
  if (item.fx) lines.push({ text: 'Has an on-hit, on-equip or on-use effect. Its text is on Wowhead (click the item).', tone: 'effect' })
  if (item.sfx) lines.push({ text: 'Comes with a random enchantment on top of these stats.', tone: 'effect' })
  if (blocked) lines.push({ text: blocked[0].toUpperCase() + blocked.slice(1), tone: 'warn' })
  for (const [sourceKind, text] of (item.src ?? []).slice(0, 3)) lines.push({ text: `${SOURCE_LABEL[sourceKind]}: ${text}`, tone: 'muted' })
  return {
    anchor,
    title: item.n,
    titleClass: `q${item.q}`,
    meta: [QUALITY[item.q], `Item level ${item.l}`].filter(Boolean).join(' · '),
    lines,
  }
}
