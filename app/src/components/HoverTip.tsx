import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { anchorTooltip, type Side } from '../lib/tooltipPlace'

export interface TipLine {
  text: ReactNode
  /** effect: green, as the game shows what an item or spell does. muted: an aside. warn: a reason something is refused. */
  tone?: 'effect' | 'muted' | 'warn'
  /** Shown at the right end of the line. */
  right?: ReactNode
}

export interface Tip {
  /** The icon the tooltip belongs to. */
  anchor: DOMRect
  side?: Side
  title: string
  /** Class for the title, such as an item quality class. */
  titleClass?: string
  meta?: string
  lines: TipLine[]
}

const WIDTH = 280

/** A tooltip beside an icon, in the same frame as the item tooltips. */
export function HoverTip({ tip }: { tip: Tip }) {
  const ref = useRef<HTMLDivElement>(null)
  // Placed after the first layout, once the height is known.
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    const at = anchorTooltip(tip.anchor, tip.side ?? 'right', { width: WIDTH, height: box.offsetHeight }, { width: window.innerWidth, height: window.innerHeight })
    box.style.left = `${at.left}px`
    box.style.top = `${at.top}px`
    box.style.visibility = 'visible'
  }, [tip])
  // Drawn at the top of the page, so no panel's filter or transform can move it.
  return createPortal(
    <div ref={ref} className="tooltip" style={{ width: WIDTH, visibility: 'hidden' }} role="tooltip">
      <div className={`tooltip-name ${tip.titleClass ?? ''}`}>{tip.title}</div>
      {tip.meta && <div className="tooltip-meta">{tip.meta}</div>}
      {tip.lines.length > 0 && (
        <div className="tooltip-lines">
          {tip.lines.map((line, i) => (
            <div key={i} className={`tip-line${line.tone ? ` ${line.tone}` : ''}`}>
              <span>{line.text}</span>
              {line.right !== undefined && <span>{line.right}</span>}
            </div>
          ))}
        </div>
      )}
    </div>,
    document.body,
  )
}
