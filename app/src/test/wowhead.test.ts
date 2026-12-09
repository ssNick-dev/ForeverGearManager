import { describe, expect, it } from 'vitest'
import { wowheadLink } from '../lib/wowhead'

describe('wowheadLink', () => {
  it('links to the item page', () => {
    expect(wowheadLink(12404)).toEqual({ href: 'https://www.wowhead.com/forever/item=12404' })
  })

  it('leaves out empty enchant and suffix fields', () => {
    expect(wowheadLink(12404, 'item:12404::::::::60:1491:::::::::')).toEqual({
      href: 'https://www.wowhead.com/forever/item=12404',
    })
  })

  it('passes on the enchant and random suffix from the game link', () => {
    expect(wowheadLink(15234, 'item:15234:849:::::-12:123:60')['data-wowhead']).toBe('ench=849&rand=-12')
  })
})

describe('compare lines beside the Wowhead tooltip', () => {
  const view = { width: 1920, height: 1000 }
  const anchor = { left: 100, top: 300, bottom: 344 }
  const box = { width: 220, height: 80 }

  it('joins the bottom of the Wowhead tooltip at its width', async () => {
    const { compareBoxPlace } = await import('../components/ItemTooltip')
    const at = compareBoxPlace({ left: 400, top: 200, bottom: 500, width: 320 }, anchor, box, view)
    expect(at).toEqual({ left: 400, top: 499, width: 320, joined: 'below' })
  })

  it('joins the top when there is no room underneath', async () => {
    const { compareBoxPlace } = await import('../components/ItemTooltip')
    const at = compareBoxPlace({ left: 400, top: 600, bottom: 980, width: 320 }, anchor, box, view)
    expect(at).toEqual({ left: 400, top: 521, width: 320, joined: 'above' })
  })

  it('sits under the item when no Wowhead tooltip is showing', async () => {
    const { compareBoxPlace } = await import('../components/ItemTooltip')
    const at = compareBoxPlace(undefined, anchor, box, view)
    expect(at).toEqual({ left: 100, top: 352, width: 220, joined: false })
  })
})
