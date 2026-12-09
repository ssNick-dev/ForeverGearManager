import { useIconUrl } from '../lib/icons'
import { formatStat } from '../lib/format'
import { wowheadLink } from '../lib/wowhead'
import type { ItemInstance } from '../lib/types'

interface Props {
  item: ItemInstance
  /** Stat shown as a badge, when the list is sorted by a stat. */
  badgeStat?: string
  onHover: (item: ItemInstance | null, anchor?: DOMRect) => void
}

export function ItemIcon({ item }: { item: ItemInstance }) {
  const url = useIconUrl(item.itemId)
  if (url) return <img className="icon-img" src={url} alt="" loading="lazy" />
  const label = item.slot ?? 'Item'
  return <span className="icon-fallback">{label.slice(0, 2)}</span>
}

export function ItemTile({ item, badgeStat, onHover }: Props) {
  const badge = badgeStat ? item.stats[badgeStat] : undefined
  return (
    <a
      className={`tile q${item.quality}`}
      {...wowheadLink(item.itemId, item.link)}
      target="_blank"
      rel="noreferrer"
      aria-label={item.name}
      onMouseEnter={(e) => onHover(item, e.currentTarget.getBoundingClientRect())}
      onMouseLeave={() => onHover(null)}
      onFocus={(e) => onHover(item, e.currentTarget.getBoundingClientRect())}
      onBlur={() => onHover(null)}
    >
      <ItemIcon item={item} />
      {item.count > 1 && <span className="tile-count">{item.count}</span>}
      {item.location === 'bank' && <span className="tile-bank" title="In the bank" />}
      {badge !== undefined ? (
        <span className="tile-strip stat">{formatStat(badge)}</span>
      ) : (
        item.slot && item.ilvl !== undefined && <span className="tile-strip">{item.ilvl}</span>
      )}
    </a>
  )
}
