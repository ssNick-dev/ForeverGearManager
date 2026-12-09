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
