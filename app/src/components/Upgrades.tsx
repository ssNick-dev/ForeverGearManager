import { useEffect, useMemo, useState } from 'react'
import { equippedSet, itemsByUid } from '../engine/sets'
import { findUpgrades, GOALS, scoreStats, UPGRADE_SLOTS, unusable, type Weights } from '../engine/upgrades'
import { formatStat } from '../lib/format'
import { dbIconUrl, loadItemDb, type DbItem, type ItemDb, type SourceKind } from '../lib/itemdb'
import { orderStatKeys, statLabel, statShort } from '../lib/stats'
import type { Snapshot } from '../lib/types'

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
  'hit', 'crit', 'expertise', 'attackPower', 'dps', 'health', 'intellect', 'spirit',
]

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
  goal: 'survival', custom: {}, hideOwned: true, showUnusable: false, phase2: false, upgradesOnly: true,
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
  const [slotId, setSlotId] = useState('head')
  const [editing, setEditing] = useState(false)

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

  const goal = GOALS.find((g) => g.id === stored.goal)
  const weights = goal ? goal.weights : stored.custom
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

  const slot = UPGRADE_SLOTS.find((s) => s.id === slotId)!
  const result = perSlot.get(slotId)
  const shown = (result?.list ?? []).filter((u) => !stored.upgradesOnly || u.gain > 0)
  const toggleSource = (id: string) =>
    setStored({
      ...stored,
      sources: stored.sources.includes(id) ? stored.sources.filter((s) => s !== id) : [...stored.sources, id],
    })
  const setWeight = (stat: string, value: number) => {
    const next = { ...weights, [stat]: value }
    if (!value) delete next[stat]
    setStored({ ...stored, goal: 'custom', custom: next })
  }

  return (
    <div className="upgrades">
      <section className="panel">
        <div className="upgrades-head">
          <div>
            <h2>Upgrades</h2>
            <p className="muted small">
              The best items you do not own for each slot, compared with what you are wearing.
              {db && ` ${db.items.length.toLocaleString()} items from the WoW Forever game data.`}
            </p>
          </div>
          <div className="goal">
            <span className="side-title">Optimize for</span>
            <div className="chips">
              {GOALS.map((g) => (
                <button
                  key={g.id}
                  className={stored.goal === g.id ? 'chip on' : 'chip'}
                  title={g.blurb}
                  onClick={() => setStored({ ...stored, goal: g.id })}
                >
                  {g.label}
                </button>
              ))}
              <button
                className={stored.goal === 'custom' ? 'chip on' : 'chip'}
                onClick={() => {
                  setStored({ ...stored, goal: 'custom', custom: Object.keys(stored.custom).length ? stored.custom : { ...weights } })
                  setEditing(true)
                }}
              >
                Custom
              </button>
            </div>
          </div>
        </div>

        <div className="upgrade-filters">
          <div className="chips wrap">
            {SOURCES.map((s) => (
              <button key={s.id} className={stored.sources.includes(s.id) ? 'chip on' : 'chip'} onClick={() => toggleSource(s.id)}>
                {s.label}
              </button>
            ))}
          </div>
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
          <button className="link" onClick={() => setEditing(!editing)}>
            {editing ? 'Hide weights' : 'Show weights'}
          </button>
        </div>

        {editing && (
          <div className="weights">
            <p className="muted small">
              Points of score per point of each stat. Hit, crit, expertise, dodge, parry and block count rating
              points, as items carry them. These presets are starting points, not simulated values; change any
              number to make your own blend.
            </p>
            <div className="weight-grid">
              {WEIGHT_STATS.map((stat) => (
                <label key={stat} className="weight">
                  <span>{statLabel(stat)}</span>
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
          <h3>{slot.label}</h3>
          <p className="muted small">
            {slot.setSlots.map((setSlot) => {
              const item = worn(setSlot)
              return (
                <span key={setSlot} className="wearing">
                  Wearing{' '}
                  {item ? (
                    <>
                      <span className={`q${item.quality} qname`}>{item.name}</span> (score {formatStat(scoreStats(item.stats, weights))})
                    </>
                  ) : (
                    'nothing'
                  )}
                  .{' '}
                </span>
              )
            })}
            {slot.setSlots.length > 1 && 'Gains are against the weaker of the two.'}
          </p>
          {!db ? (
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
              <tbody>
                {shown.map((u) => {
                  const blocked = stored.showUnusable ? unusable(u.item, snapshot, slotId) : undefined
                  const order = orderStatKeys(u.changes.map(([s]) => s))
                  return (
                    <tr key={u.item.id} className={blocked ? 'dim' : ''}>
                      <td>
                        <a className={`upgrade-item q${u.item.q}`} href={`https://www.wowhead.com/forever/item=${u.item.id}`} target="_blank" rel="noreferrer">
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
            </table>
          )}
          <p className="muted small">
            Scores add up item stats only. Enchants, set bonuses and proc or use effects are not counted. Item data
            is from <a href="https://github.com/wowsims/forever">WoWSims Forever</a> ({db?.source ?? 'loading'}).
          </p>
        </section>
      </div>
    </div>
  )
}
