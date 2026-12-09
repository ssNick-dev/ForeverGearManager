import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { formatStat } from '../lib/format'
import { orderStatKeys, QUALITY_NAMES, statLabel } from '../lib/stats'
import { LOCATION_LABEL, type ItemInstance } from '../lib/types'
import { useWowheadTooltips } from '../lib/wowhead'

interface Props {
  item: ItemInstance
  anchor: DOMRect
  /** Equipped item in the same slot, for the difference lines. */
  equipped?: ItemInstance
}

const WIDTH = 300
const COMPACT_WIDTH = 220

export function ItemTooltip({ item, anchor, equipped }: Props) {
  const left = anchor.right + 12 + WIDTH > window.innerWidth ? anchor.left - WIDTH - 12 : anchor.right + 12
  const top = Math.max(8, Math.min(anchor.top, window.innerHeight - 360))
  const keys = orderStatKeys(Object.keys(item.stats))
  const diffs = equipped ? difference(item, equipped) : []
  const wowhead = useWowheadTooltips()

  // Wowhead draws the item itself. What it cannot know is how the item
  // compares with what is worn, so that stays, tucked under the item.
  if (wowhead) {
    if (diffs.length === 0) return null
    return (
      <CompareBox anchor={anchor}>
        <div className="tooltip-diff-title">Compared with {equipped!.name}</div>
        {diffs.map(([key, delta]) => (
          <div key={key} className={delta > 0 ? 'gain' : 'loss'}>
            {delta > 0 ? '+' : '−'}
            {formatStat(Math.abs(delta))} {statLabel(key)}
          </div>
        ))}
      </CompareBox>
    )
  }

  return (
    <div className="tooltip" style={{ left: Math.max(8, left), top, width: WIDTH }} role="tooltip">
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
    </div>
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

/** Where the compare lines go: joined to Wowhead's tooltip when it is on screen, else under the item. */
export function compareBoxPlace(
  host: { left: number; top: number; bottom: number; width: number } | undefined,
  anchor: { left: number; top: number; bottom: number },
  box: { width: number; height: number },
  view: { width: number; height: number },
): { left: number; top: number; width: number; joined: 'below' | 'above' | false } {
  if (host) {
    const below = host.bottom + box.height <= view.height - 4
    const above = host.top - box.height >= 4
    if (below || above) {
      return {
        left: host.left,
        top: below ? host.bottom - 1 : host.top - box.height + 1,
        width: host.width,
        joined: below ? 'below' : 'above',
      }
    }
  }
  const under = anchor.bottom + 8
  return {
    left: Math.max(8, Math.min(anchor.left, view.width - box.width - 8)),
    top: under + box.height > view.height ? Math.max(8, anchor.top - 8 - box.height) : under,
    width: box.width,
    joined: false,
  }
}

/** Wowhead's tooltip element, when it is showing. */
function wowheadBox(): DOMRect | undefined {
  for (const el of document.querySelectorAll<HTMLElement>('.wowhead-tooltip')) {
    const style = getComputedStyle(el)
    const rect = el.getBoundingClientRect()
    if (style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0) return rect
  }
  return undefined
}

function CompareBox({ anchor, children }: { anchor: DOMRect; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)

  // Wowhead moves its tooltip with the pointer, so follow it frame by frame.
  useLayoutEffect(() => {
    let frame = 0
    const place = () => {
      const el = ref.current
      if (el) {
        const host = wowheadBox()
        const at = compareBoxPlace(
          host,
          anchor,
          { width: host ? host.width : COMPACT_WIDTH, height: el.offsetHeight },
          { width: window.innerWidth, height: window.innerHeight },
        )
        el.style.left = `${at.left}px`
        el.style.top = `${at.top}px`
        el.style.width = `${at.width}px`
        el.dataset.joined = at.joined || 'no'
        // Until Wowhead has drawn its tooltip there is nothing to join; stay
        // hidden for a moment instead of sitting where it will appear.
        el.style.visibility = 'visible'
      }
      frame = requestAnimationFrame(place)
    }
    place()
    return () => cancelAnimationFrame(frame)
  }, [anchor])

  return (
    <div ref={ref} className="tooltip compare" style={{ visibility: 'hidden', width: COMPACT_WIDTH }} role="tooltip">
      {children}
    </div>
  )
}
