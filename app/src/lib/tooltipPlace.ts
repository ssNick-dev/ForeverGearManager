// Where item tooltips go. As in the game, a tooltip belongs to the slot it
// describes and does not follow the pointer: it opens beside the icon, level
// with its top, and a comparison tooltip opens beside that.

export type Side = 'left' | 'right'

interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

interface Size {
  width: number
  height: number
}

const GAP = 8
const JOIN = 4
const EDGE = 8

function clampTop(top: number, height: number, view: Size): number {
  return Math.max(EDGE, Math.min(top, view.height - height - EDGE))
}

export function anchorTooltip(anchor: Box, side: Side, size: Size, view: Size): { left: number; top: number; side: Side } {
  const onRight = anchor.right + GAP
  const onLeft = anchor.left - GAP - size.width
  const fitsRight = onRight + size.width <= view.width - EDGE
  const fitsLeft = onLeft >= EDGE
  const used: Side = side === 'right' ? (fitsRight || !fitsLeft ? 'right' : 'left') : fitsLeft || !fitsRight ? 'left' : 'right'
  return { left: used === 'right' ? onRight : onLeft, top: clampTop(anchor.top, size.height, view), side: used }
}

export function besideTooltip(
  main: { left: number; top: number; width: number; height: number },
  side: Side,
  size: Size,
  view: Size,
): { left: number; top: number } {
  const onRight = main.left + main.width + JOIN
  const onLeft = main.left - JOIN - size.width
  const fitsRight = onRight + size.width <= view.width - EDGE
  const fitsLeft = onLeft >= EDGE
  const top = clampTop(main.top, size.height, view)
  if (side === 'right' ? fitsRight : fitsLeft) return { left: side === 'right' ? onRight : onLeft, top }
  if (fitsRight) return { left: onRight, top }
  if (fitsLeft) return { left: onLeft, top }
  return { left: main.left, top: main.top + main.height + JOIN }
}
