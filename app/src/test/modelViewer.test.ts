import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseImport } from '../lib/importer'
import { exportedItems, viewerSlot, visibleItems } from '../lib/modelViewer'

const fixture = readFileSync(new URL('./fixtures/nightelf-warrior-60-v0.1.3.txt', import.meta.url), 'utf8')

describe('model viewer gear', () => {
  it('maps every equipped item from a real export to its slot', () => {
    const [snapshot] = parseImport(fixture)
    const items = exportedItems(snapshot)
    const equipped = snapshot.items.filter((i) => i.location === 'equipped')
    expect(items).toHaveLength(equipped.length)
    expect(new Set(items.map((i) => i.slot)).size).toBe(items.length)
    expect(items.some((i) => i.slot === 'MAIN_HAND')).toBe(true)
  })

  it('leaves out slots a model cannot show', () => {
    const shown = visibleItems([
      { slot: 'HEAD', itemId: 1 },
      { slot: 'NECK', itemId: 2 },
      { slot: 'FINGER_1', itemId: 3 },
      { slot: 'TRINKET_2', itemId: 4 },
      { slot: 'OFF_HAND', itemId: 5 },
    ])
    expect(shown.map((i) => i.slot)).toEqual(['HEAD', 'OFF_HAND'])
  })

  it('puts one-handers in the hand they are equipped in', () => {
    expect(viewerSlot('MAIN_HAND', 13)).toBe(21)
    expect(viewerSlot('OFF_HAND', 13)).toBe(22)
    expect(viewerSlot('OFF_HAND', 14)).toBe(14)
    expect(viewerSlot('MAIN_HAND', 17)).toBe(17)
    expect(viewerSlot('CHEST', 20)).toBe(20)
  })
})
