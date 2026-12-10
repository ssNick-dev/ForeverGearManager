import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { formatStat } from '../lib/format'
import { orderStatKeys, QUALITY_NAMES, statLabel } from '../lib/stats'
import { anchorTooltip, besideTooltip, type Side } from '../lib/tooltipPlace'
import { LOCATION_LABEL, type ItemInstance } from '../lib/types'

interface Props {
  item: ItemInstance
  /** The icon the tooltip belongs to. */
  anchor: DOMRect
  /** Which side of the icon it opens on, when there is room. */
  side?: Side
  /** Equipped item in the same slot. It gets its own tooltip beside this one, as in game. */
  equipped?: ItemInstance
}

const WIDTH = 300

export function ItemTooltip({ item, anchor, side = 'right', equipped }: Props) {
  const mainRef = useRef<HTMLDivElement>(null)
  const wornRef = useRef<HTMLDivElement>(null)

  // Placed after the first layout, once the height is known.
  useLayoutEffect(() => {
    const main = mainRef.current
    if (!main) return
    const view = { width: window.innerWidth, height: window.innerHeight }
    let at = anchorTooltip(anchor, side, { width: WIDTH, height: main.offsetHeight }, view)
    if (wornRef.current) {
      // The pair opens on the side that has room for both, so the equipped item's tooltip never covers what is pointed at.
      const pairFits = (s: Side) => (s === 'right' ? anchor.right + 2 * WIDTH + 20 <= view.width : anchor.left - 2 * WIDTH - 20 >= 0)
      const other: Side = at.side === 'right' ? 'left' : 'right'
      if (!pairFits(at.side) && pairFits(other)) {
        at = { left: other === 'right' ? anchor.right + 8 : anchor.left - 8 - WIDTH, top: at.top, side: other }
      }
    }
    main.style.left = `${at.left}px`
    main.style.top = `${at.top}px`
    main.style.visibility = 'visible'
    const worn = wornRef.current
    if (worn) {
      const beside = besideTooltip(
        { left: at.left, top: at.top, width: WIDTH, height: main.offsetHeight },
        at.side,
        { width: WIDTH, height: worn.offsetHeight },
        view,
      )
      worn.style.left = `${beside.left}px`
      worn.style.top = `${beside.top}px`
      worn.style.visibility = 'visible'
    }
  }, [item, anchor, side, equipped])

  // Drawn at the top of the page: inside a panel, a filter or transform on the panel would move a fixed box.
  return createPortal(
    <>
      <div ref={mainRef} className="tooltip" style={{ width: WIDTH, visibility: 'hidden' }} role="tooltip">
        <Body item={item} equipped={equipped} />
      </div>
      {equipped && (
        <div ref={wornRef} className="tooltip worn" style={{ width: WIDTH, visibility: 'hidden' }}>
          <div className="tooltip-tag">Currently equipped</div>
          <Body item={equipped} />
        </div>
      )}
    </>,
    document.body,
  )
}

function Body({ item, equipped }: { item: ItemInstance; equipped?: ItemInstance }) {
  const keys = orderStatKeys(Object.keys(item.stats))
  const diffs = equipped ? difference(item, equipped) : []
  return (
    <>
      <div className={`tooltip-name q${item.quality}`}>{item.name}</div>
      <div className="tooltip-meta">
        {[item.slot, QUALITY_NAMES[item.quality], item.ilvl ? `Item level ${item.ilvl}` : null]
          .filter(Boolean)
          .join(' · ')}
      </div>

      {item.tip && item.tip.length > 1 ? (
        <div className="tooltip-lines">
          {item.tip.slice(1).map((line, i) => {
            const [leftText, rightText] = line.split('\t')
            const effect = /^(Equip|Use|Chance on hit|Set):/i.test(leftText)
            return (
              <div key={i} className={effect ? 'tip-line effect' : 'tip-line'}>
                <span>{leftText}</span>
                {rightText && <span>{rightText}</span>}
              </div>
            )
          })}
        </div>
      ) : (
        keys.length > 0 && (
          <div className="tooltip-lines">
            {keys.map((key) => (
              <div key={key} className="tip-line">
                <span>
                  +{formatStat(item.stats[key])} {statLabel(key)}
                </span>
              </div>
            ))}
          </div>
        )
      )}

      {diffs.length > 0 && (
        <div className="tooltip-diff">
          <div className="tooltip-diff-title">Compared with {equipped!.name}</div>
          {diffs.map(([key, delta]) => (
            <div key={key} className={delta > 0 ? 'gain' : 'loss'}>
              {delta > 0 ? '+' : '−'}
              {formatStat(Math.abs(delta))} {statLabel(key)}
            </div>
          ))}
        </div>
      )}

      <div className="tooltip-foot">
        {LOCATION_LABEL[item.location]}
        {item.count > 1 ? ` · ${item.count} in stack` : ''}
        {item.statSource === 'tooltip' ? ' · stats read from tooltip text' : ''}
      </div>
    </>
  )
}

function difference(item: ItemInstance, equipped: ItemInstance): [string, number][] {
  const keys = orderStatKeys([...Object.keys(item.stats), ...Object.keys(equipped.stats)])
  const out: [string, number][] = []
  for (const key of keys) {
    const delta = Math.round(((item.stats[key] ?? 0) - (equipped.stats[key] ?? 0)) * 100) / 100
    if (delta !== 0) out.push([key, delta])
  }
  return out
}
