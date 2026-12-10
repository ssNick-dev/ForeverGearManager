import { useState } from 'react'
import { QUALITY_NAMES } from '../lib/stats'
import type { ItemInstance } from '../lib/types'
import { ItemTooltip } from './ItemTooltip'

/** An owned item's name in its quality colour, with the item tooltip on hover. */
export function ItemName({ item, compare }: { item?: ItemInstance; /** Shown beside the tooltip as the equipped item. */ compare?: ItemInstance }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null)
  if (!item) return <span className="muted">Empty</span>
  return (
    <>
      <span
        className={`q${item.quality} item-name`}
        aria-label={`${item.name}, ${QUALITY_NAMES[item.quality]}`}
        tabIndex={0}
        onMouseEnter={(e) => setAnchor(e.currentTarget.getBoundingClientRect())}
        onMouseLeave={() => setAnchor(null)}
        onFocus={(e) => setAnchor(e.currentTarget.getBoundingClientRect())}
        onBlur={() => setAnchor(null)}
      >
        {item.name}
      </span>
      {anchor && <ItemTooltip item={item} anchor={anchor} equipped={compare && compare !== item ? compare : undefined} />}
    </>
  )
}
