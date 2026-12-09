import { useMemo, useState } from 'react'
import { ago, formatStat } from '../lib/format'
import { orderStatKeys, QUALITY_NAMES, SLOT_ORDER, statLabel, statShort } from '../lib/stats'
import { LOCATION_LABEL, LOCATIONS, type ItemInstance, type Location, type Snapshot } from '../lib/types'
import { ItemIcon, ItemTile } from './ItemTile'
import { ItemTooltip } from './ItemTooltip'

type View = 'tiles' | 'table'

const BASE_SORTS = [
  ['slot', 'Slot'],
  ['name', 'Name'],
  ['quality', 'Quality'],
  ['ilvl', 'Item level'],
] as const

const OTHER = 'Other items'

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

export function Inventory({ snapshot }: { snapshot: Snapshot }) {
  const [search, setSearch] = useState('')
  const [locations, setLocations] = useState<Set<Location>>(new Set(LOCATIONS))
  const [slot, setSlot] = useState('')
  const [minQuality, setMinQuality] = useState(0)
  const [gearOnly, setGearOnly] = useState(false)
  const [sort, setSort] = useState('slot')
  const [descending, setDescending] = useState(false)
  const [view, setView] = useState<View>('tiles')
  const [hover, setHover] = useState<{ item: ItemInstance; anchor: DOMRect } | null>(null)

  const items = snapshot.items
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
        if (!locations.has(item.location)) return false
        if (slot && item.slot !== slot) return false
        if (item.quality < minQuality) return false
        if (gearOnly && !item.slot) return false
        if (sortIsStat && !(sort in item.stats)) return false
        if (words.length === 0) return true
        const haystack = [item.name, item.slot ?? '', ...Object.keys(item.stats).map(statLabel)].join(' ').toLowerCase()
        return words.every((word) => haystack.includes(word))
      })
      .sort((a, b) => compare(a, b, sort, descending))
  }, [items, locations, slot, minQuality, gearOnly, search, sort, descending, sortIsStat])

  function chooseSort(next: string) {
    if (next === sort) {
      setDescending(!descending)
      return
    }
    setSort(next)
    // Bigger is better for everything except names and slot order.
    setDescending(next !== 'name' && next !== 'slot')
  }

  function toggleLocation(location: Location) {
    const next = new Set(locations)
    if (next.has(location)) next.delete(location)
    else next.add(location)
    setLocations(next)
  }

  const onHover = (item: ItemInstance | null, anchor?: DOMRect) =>
    setHover(item && anchor ? { item, anchor } : null)

  const filtersActive =
    search !== '' || slot !== '' || minQuality > 0 || gearOnly || locations.size !== LOCATIONS.length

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
          {LOCATIONS.map((location) => (
            <button
              key={location}
              className={locations.has(location) ? 'chip on' : 'chip'}
              aria-pressed={locations.has(location)}
              onClick={() => toggleLocation(location)}
            >
              {LOCATION_LABEL[location]}
              <span className="chip-count">{items.filter((i) => i.location === location).length}</span>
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
        <label className="check-label">
          <input type="checkbox" checked={gearOnly} onChange={(e) => setGearOnly(e.target.checked)} />
          Gear only
        </label>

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

      <div className="result-line">
        {filtered.length} of {items.length} items
        {sortIsStat && ` · showing only items with ${statLabel(sort)}`}
        {filtersActive && (
          <button
            className="link"
            onClick={() => {
              setSearch('')
              setSlot('')
              setMinQuality(0)
              setGearOnly(false)
              setLocations(new Set(LOCATIONS))
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <p className="empty-note">No items match these filters.</p>
      ) : view === 'tiles' ? (
        <TileView
          snapshot={snapshot}
          items={filtered}
          groupBySlot={sort === 'slot'}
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
  snapshot: Snapshot
  items: ItemInstance[]
  groupBySlot: boolean
  badgeStat?: string
  onHover: (item: ItemInstance | null, anchor?: DOMRect) => void
}

function TileView({ snapshot, items, groupBySlot, badgeStat, onHover }: TileViewProps) {
  return (
    <div className="locations">
      {LOCATIONS.map((location) => {
        const here = items.filter((i) => i.location === location)
        if (here.length === 0) return null
        const groups = new Map<string, ItemInstance[]>()
        for (const item of here) {
          const key = groupBySlot ? (item.slot ?? OTHER) : ''
          groups.set(key, [...(groups.get(key) ?? []), item])
        }
        return (
          <section key={location} className="panel location">
            <header className="panel-head">
              <h2>{LOCATION_LABEL[location]}</h2>
              <span className="muted">
                {here.length} items
                {location === 'bank' && ` · scanned ${ago(snapshot.bankScannedAt)}`}
              </span>
            </header>
            <div className={groupBySlot ? 'slot-groups' : ''}>
              {[...groups.entries()].map(([name, group]) => (
                <div key={name} className="slot-group">
                  {name && <div className="slot-name">{name}</div>}
                  <div className="tiles">
                    {group.map((item) => (
                      <ItemTile key={item.uid} item={item} badgeStat={badgeStat} onHover={onHover} />
                    ))}
                  </div>
                </div>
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
                  href={`https://www.wowhead.com/forever/item=${item.itemId}`}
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
