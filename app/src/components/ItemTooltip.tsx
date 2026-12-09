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
    const below = anchor.bottom + 8
    const compactTop = below + 40 + diffs.length * 20 > window.innerHeight ? Math.max(8, anchor.top - 48 - diffs.length * 20) : below
    const compactLeft = Math.max(8, Math.min(anchor.left, window.innerWidth - COMPACT_WIDTH - 8))
    return (
      <div className="tooltip compare" style={{ left: compactLeft, top: compactTop, width: COMPACT_WIDTH }} role="tooltip">
        <div className="tooltip-diff-title">Compared with {equipped!.name}</div>
        {diffs.map(([key, delta]) => (
          <div key={key} className={delta > 0 ? 'gain' : 'loss'}>
            {delta > 0 ? '+' : '−'}
            {formatStat(Math.abs(delta))} {statLabel(key)}
          </div>
        ))}
      </div>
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
