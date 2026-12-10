import { useMemo, useState } from 'react'
import { formatStat } from '../lib/format'
import { orderStatKeys, QUALITY_NAMES, SLOT_ORDER, statLabel, statShort } from '../lib/stats'
import { LOCATION_LABEL, type ItemInstance, type Snapshot } from '../lib/types'
import { wowheadLink } from '../lib/wowhead'
import { ItemIcon, ItemTile } from './ItemTile'
import { ItemTooltip } from './ItemTooltip'

type View = 'tiles' | 'table'

const BASE_SORTS = [
  ['ilvl', 'Item level'],
  ['name', 'Name'],
  ['quality', 'Quality'],
] as const

/** Where an item lives matters little: bags and bank form one stored pool. */
type Pool = 'equipped' | 'stored'
const POOLS: Pool[] = ['equipped', 'stored']
const POOL_LABEL: Record<Pool, string> = { equipped: 'Equipped', stored: 'Stored' }
const poolOf = (item: ItemInstance): Pool => (item.location === 'equipped' ? 'equipped' : 'stored')

const OTHER = 'Other items'

const isGear = (item: ItemInstance) => item.slot !== null && item.slot !== 'Ammo'

function slotRank(item: ItemInstance): number {
  const index = item.slot ? SLOT_ORDER.indexOf(item.slot) : -1
  return index === -1 ? SLOT_ORDER.length : index
}

function compare(a: ItemInstance, b: ItemInstance, sort: string, descending: boolean): number {
  let result: number
  if (sort === 'name') result = a.name.localeCompare(b.name)
  else if (sort === 'slot') result = slotRank(a) - slotRank(b)
  else if (sort === 'quality') result = a.quality - b.quality
  else if (sort === 'ilvl') result = (a.ilvl ?? 0) - (b.ilvl ?? 0)
  else result = (a.stats[sort] ?? 0) - (b.stats[sort] ?? 0)
  if (descending) result = -result
  // Stable, predictable ties: better quality, then higher level, then name.
  return result || b.quality - a.quality || (b.ilvl ?? 0) - (a.ilvl ?? 0) || a.name.localeCompare(b.name)
}

export function Inventory({ snapshot, onDeleteAll }: { snapshot: Snapshot; /** Removes this character's imported items from the browser. */ onDeleteAll?: () => void }) {
  const [confirming, setConfirming] = useState(false)
  const [search, setSearch] = useState('')
  const [locations, setLocations] = useState<Set<Pool>>(new Set(POOLS))
  const [slot, setSlot] = useState('')
  const [minQuality, setMinQuality] = useState(0)
  const [sort, setSort] = useState('ilvl')
  const [descending, setDescending] = useState(true)
  const [view, setView] = useState<View>('tiles')
  const [hover, setHover] = useState<{ item: ItemInstance; anchor: DOMRect } | null>(null)

  // Gear only: consumables, reagents and quest items are not tracked.
  const items = useMemo(() => snapshot.items.filter(isGear), [snapshot.items])
  const statKeys = useMemo(() => orderStatKeys(items.flatMap((i) => Object.keys(i.stats))), [items])
  const slots = useMemo(
    () => SLOT_ORDER.filter((name) => items.some((i) => i.slot === name)),
    [items],
  )
  const equippedBySlot = useMemo(() => {
    const map = new Map<string, ItemInstance>()
    for (const item of items) {
      if (item.location === 'equipped' && item.slot && !map.has(item.slot)) map.set(item.slot, item)
    }
    return map
  }, [items])

  const sortIsStat = !BASE_SORTS.some(([key]) => key === sort)

  const filtered = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean)
    return items
      .filter((item) => {
        if (!locations.has(poolOf(item))) return false
        if (slot && item.slot !== slot) return false
        if (item.quality < minQuality) return false
        if (sortIsStat && !(sort in item.stats)) return false
        if (words.length === 0) return true
        const haystack = [item.name, item.slot ?? '', ...Object.keys(item.stats).map(statLabel)].join(' ').toLowerCase()
        return words.every((word) => haystack.includes(word))
      })
      .sort((a, b) => compare(a, b, sort, descending))
  }, [items, locations, slot, minQuality, search, sort, descending, sortIsStat])

  function chooseSort(next: string) {
    if (next === sort) {
      setDescending(!descending)
      return
    }
    setSort(next)
    // Bigger is better for everything except names and slot order.
    setDescending(next !== 'name' && next !== 'slot')
  }

  function toggleLocation(location: Pool) {
    const next = new Set(locations)
    if (next.has(location)) next.delete(location)
    else next.add(location)
    setLocations(next)
  }

  const onHover = (item: ItemInstance | null, anchor?: DOMRect) =>
    setHover(item && anchor ? { item, anchor } : null)

  const filtersActive =
    search !== '' || slot !== '' || minQuality > 0 || locations.size !== POOLS.length || sortIsStat

  function clearAll() {
    setSearch('')
    setSlot('')
    setMinQuality(0)
    setLocations(new Set(POOLS))
    // Sorting by a stat hides items without it, so it goes back to item level too.
    setSort('ilvl')
    setDescending(true)
  }

  return (
    <div className="inventory">
      <div className="toolbar">
        <input
          className="search"
          type="search"
          placeholder="Search name, slot or stat"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search items"
        />
        <div className="chips" role="group" aria-label="Location">
          {POOLS.map((pool) => (
            <button
              key={pool}
              className={locations.has(pool) ? 'chip on' : 'chip'}
              aria-pressed={locations.has(pool)}
              onClick={() => toggleLocation(pool)}
              title={pool === 'stored' ? 'Bags and bank together' : undefined}
            >
              {POOL_LABEL[pool]}
              <span className="chip-count">{items.filter((i) => poolOf(i) === pool).length}</span>
            </button>
          ))}
        </div>
        <select value={slot} onChange={(e) => setSlot(e.target.value)} aria-label="Slot">
          <option value="">All slots</option>
          {slots.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <select value={minQuality} onChange={(e) => setMinQuality(Number(e.target.value))} aria-label="Minimum quality">
          <option value={0}>Any quality</option>
          {[2, 3, 4, 5].map((q) => (
            <option key={q} value={q}>
              {QUALITY_NAMES[q]} or better
            </option>
          ))}
        </select>
        {/* Always in the same place, so clearing never moves the other controls. */}
        <button type="button" className="secondary" disabled={!filtersActive} onClick={clearAll}>
          Reset filters
        </button>
        {onDeleteAll && (
          <div className="toolbar-right delete-all">
            {confirming ? (
              <>
                <span className="warn-text">Delete all {items.length} items of this character from this browser?</span>
                <button type="button" className="secondary danger" onClick={onDeleteAll}>
                  Delete
                </button>
                <button type="button" className="secondary" onClick={() => setConfirming(false)}>
                  Keep
                </button>
              </>
            ) : (
              <button
                type="button"
                className="secondary danger"
                title="Removes everything imported for this character from this browser. Your game is not touched, and you can import again at any time. Saved sets and stat priorities are kept."
                onClick={() => setConfirming(true)}
              >
                Delete all items
              </button>
            )}
          </div>
        )}
      </div>

      <div className="result-line">
        <span className="result-count">
          <span className="count-num">
            {filtered.length} of {items.length} items
          </span>
          {sortIsStat && ` · showing only items with ${statLabel(sort)}`}
        </span>
        <div className="toolbar-right">
          <label className="sort-label">
            Sort
            <select value={sort} onChange={(e) => chooseSort(e.target.value)}>
              {BASE_SORTS.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
              {statKeys.length > 0 && (
                <optgroup label="Stats">
                  {statKeys.map((key) => (
                    <option key={key} value={key}>
                      {statLabel(key)}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          <button
            className="secondary square"
            onClick={() => setDescending(!descending)}
            aria-label={descending ? 'Sorted high to low' : 'Sorted low to high'}
            title={descending ? 'High to low' : 'Low to high'}
          >
            {descending ? '↓' : '↑'}
          </button>
          <div className="segmented" role="group" aria-label="View">
            <button className={view === 'tiles' ? 'on' : ''} onClick={() => setView('tiles')}>
              Tiles
            </button>
            <button className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>
              Table
            </button>
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="empty-note">No items match these filters.</p>
      ) : view === 'tiles' ? (
        <TileView
          items={filtered}
          badgeStat={sortIsStat ? sort : undefined}
          onHover={onHover}
        />
      ) : (
        <TableView items={filtered} statKeys={statKeys} sort={sort} descending={descending} onSort={chooseSort} onHover={onHover} />
      )}

      {hover && (
        <ItemTooltip
          item={hover.item}
          anchor={hover.anchor}
          equipped={
            hover.item.location !== 'equipped' && hover.item.slot ? equippedBySlot.get(hover.item.slot) : undefined
          }
        />
      )}
    </div>
  )
}

interface TileViewProps {
  items: ItemInstance[]
  badgeStat?: string
  onHover: (item: ItemInstance | null, anchor?: DOMRect) => void
}

/** One row per slot, the way DIM lays out a bucket: what is worn first, then
    everything stored, in the chosen sort order. */
function TileView({ items, badgeStat, onHover }: TileViewProps) {
  const rows = new Map<string, ItemInstance[]>()
  for (const name of [...SLOT_ORDER, OTHER]) rows.set(name, [])
  for (const item of items) (rows.get(item.slot ?? OTHER) ?? rows.get(OTHER)!).push(item)
  return (
    <div
      className="panel gear-rows"
      // Slots run down two columns that share their row heights, so the halves stay level.
      style={{ ['--rows' as string]: Math.ceil([...rows.values()].filter((row) => row.length > 0).length / 2) }}
    >
      {[...rows.entries()].map(([name, row]) => {
        if (row.length === 0) return null
        const worn = row.filter((i) => i.location === 'equipped')
        const stored = row.filter((i) => i.location !== 'equipped')
        return (
          <section key={name} className="gear-row">
            <header className="gear-row-head">
              <span className="gear-row-name">{name}</span>
              <span className="gear-row-count">{row.length}</span>
            </header>
            <div className={worn.length ? 'gear-worn' : 'gear-worn none'}>
              {worn.map((item) => (
                <ItemTile key={item.uid} item={item} badgeStat={badgeStat} onHover={onHover} />
              ))}
            </div>
            <div className="tiles">
              {stored.map((item) => (
                <ItemTile key={item.uid} item={item} badgeStat={badgeStat} onHover={onHover} />
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

interface TableViewProps {
  items: ItemInstance[]
  statKeys: string[]
  sort: string
  descending: boolean
  onSort: (key: string) => void
  onHover: (item: ItemInstance | null, anchor?: DOMRect) => void
}

function TableView({ items, statKeys, sort, descending, onSort, onHover }: TableViewProps) {
  const columns = statKeys.filter((key) => items.some((i) => key in i.stats))
  const head = (key: string, label: string, numeric = false, title?: string) => (
    <th key={key} className={numeric ? 'num' : ''} aria-sort={sort === key ? (descending ? 'descending' : 'ascending') : 'none'}>
      <button onClick={() => onSort(key)} title={title}>
        {label}
        {sort === key && <span className="sort-mark">{descending ? ' ↓' : ' ↑'}</span>}
      </button>
    </th>
  )
  return (
    <div className="panel table-wrap">
      <table className="items">
        <thead>
          <tr>
            {head('name', 'Item')}
            {head('slot', 'Slot')}
            <th>Where</th>
            {head('ilvl', 'iLvl', true, 'Item level')}
            {columns.map((key) => head(key, statShort(key), true, statLabel(key)))}
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.uid}>
              <td
                className="name-cell"
                onMouseEnter={(e) => onHover(item, e.currentTarget.getBoundingClientRect())}
                onMouseLeave={() => onHover(null)}
              >
                <span className={`tile small q${item.quality}`}>
                  <ItemIcon item={item} />
                </span>
                <a
                  className={`q${item.quality}`}
                  {...wowheadLink(item.itemId, item.link)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {item.name}
                </a>
                {item.count > 1 && <span className="muted"> ×{item.count}</span>}
              </td>
              <td>{item.slot ?? ''}</td>
              <td>{LOCATION_LABEL[item.location]}</td>
              <td className="num">{item.ilvl ?? ''}</td>
              {columns.map((key) => (
                <td key={key} className={sort === key ? 'num sorted' : 'num'}>
                  {key in item.stats ? formatStat(item.stats[key]) : ''}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
