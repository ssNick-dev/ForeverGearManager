import { describe, expect, it } from 'vitest'
import { anchorTooltip, besideTooltip } from '../lib/tooltipPlace'

const view = { width: 1920, height: 1000 }
const size = { width: 300, height: 200 }

describe('item tooltip anchored to its slot, as in game', () => {
  it('sits to the right of the slot, level with its top', () => {
    const at = anchorTooltip({ left: 500, right: 542, top: 300, bottom: 342 }, 'right', size, view)
    expect(at).toEqual({ left: 550, top: 300, side: 'right' })
  })

  it('sits to the left of a right-column slot', () => {
    const at = anchorTooltip({ left: 1300, right: 1342, top: 300, bottom: 342 }, 'left', size, view)
    expect(at).toEqual({ left: 992, top: 300, side: 'left' })
  })

  it('flips to the other side when it would leave the screen', () => {
    const at = anchorTooltip({ left: 1800, right: 1842, top: 300, bottom: 342 }, 'right', size, view)
    expect(at).toEqual({ left: 1492, top: 300, side: 'left' })
  })

  it('moves up so the bottom stays on screen', () => {
    const at = anchorTooltip({ left: 500, right: 542, top: 900, bottom: 942 }, 'right', size, view)
    expect(at).toEqual({ left: 550, top: 792, side: 'right' })
  })
})

describe('comparison tooltip', () => {
  it('sits beside the item tooltip, away from the slot', () => {
    const at = besideTooltip({ left: 550, top: 300, width: 300, height: 200 }, 'right', size, view)
    expect(at).toEqual({ left: 854, top: 300 })
  })

  it('goes on the left of a tooltip that opened leftwards', () => {
    const at = besideTooltip({ left: 992, top: 300, width: 300, height: 200 }, 'left', size, view)
    expect(at).toEqual({ left: 688, top: 300 })
  })

  it('falls back to underneath when neither side has room', () => {
    const at = besideTooltip({ left: 20, top: 100, width: 300, height: 200 }, 'left', size, { width: 500, height: 1000 })
    expect(at).toEqual({ left: 20, top: 304 })
  })
})
