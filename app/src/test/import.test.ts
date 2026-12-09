import { describe, expect, it } from 'vitest'
import { ImportError, parseImport } from '../lib/importer'
import { sampleExport } from '../lib/sample'
import { runAddon } from './runAddon'

const withBank = `
  MOCK_FIRE("BANKFRAME_OPENED")
  SlashCmdList.FOREVERGEAREXPORT()
  return ForeverGearExportDB.chars["Tester@Normal"].export
`

describe('addon export into the importer', () => {
  it('carries equipped, bag and bank items end to end', () => {
    const [snapshot] = parseImport(runAddon(withBank))
    expect(snapshot.character).toMatchObject({ name: 'Tester', class: 'WARRIOR', level: 60 })
    const byLocation = (loc: string) => snapshot.items.filter((i) => i.location === loc).map((i) => i.itemId)
    expect(byLocation('equipped')).toEqual([16731, 18348])
    // Backpack plus the reagent bag. Keyring items are not gear and are left out.
    expect(byLocation('bags')).toEqual([13446, 12602, 13446])
    expect(byLocation('bank')).toEqual([16731])
    expect(snapshot.bankScannedAt).toBeGreaterThan(0)
    expect(snapshot.meta?.interface).toBe(16001)
    expect(snapshot.meta?.api?.['C_Item.GetItemStats']).toBe(true)
    expect(snapshot.meta?.api?.['GetExpertise']).toBe(false)
  })

  it('uses the game stats when present and the tooltip otherwise', () => {
    const [snapshot] = parseImport(runAddon(withBank))
    const helm = snapshot.items.find((i) => i.itemId === 16731)!
    expect(helm.statSource).toBe('game')
    expect(helm.stats).toEqual({ armor: 526, stamina: 23, strength: 15 })
    expect(helm.slot).toBe('Head')
    const shield = snapshot.items.find((i) => i.itemId === 12602)!
    expect(shield.statSource).toBe('tooltip')
    expect(shield.stats).toEqual({ armor: 2153, blockValue: 40, stamina: 7, defense: 10 })
    const potion = snapshot.items.find((i) => i.itemId === 13446)!
    expect(potion).toMatchObject({ count: 5, slot: null, statSource: 'none' })
  })

  it('keeps quotes in names and decimals in stats', () => {
    const [snapshot] = parseImport(runAddon(withBank))
    const sword = snapshot.items.find((i) => i.itemId === 18348)!
    expect(sword.name).toBe('Quel\'Serrar "the High Blade"')
    expect(sword.stats.dps).toBe(52.5)
  })

  it('records sheet totals and omits calls the client lacks', () => {
    const [snapshot] = parseImport(runAddon(withBank))
    expect(snapshot.sheet).toMatchObject({ healthMax: 6120, armor: 6100, defense: 342, stamina: 113 })
    expect(snapshot.sheet.dodge).toBeCloseTo(12.3457, 4)
    // Stamina 113 with 30 from gear and buffs and 2 lost to a debuff.
    expect(snapshot.sheet.base).toMatchObject({ stamina: 85 })
    expect(snapshot.sheet).not.toHaveProperty('parry')
    expect(snapshot.sheet.ratings).toEqual({ '6': 30 })
  })

  it('exports without a bank section before the bank is opened', () => {
    const text = runAddon(`
      SlashCmdList.FOREVERGEAREXPORT()
      return ForeverGearExportDB.chars["Tester@Normal"].export
    `)
    const [snapshot] = parseImport(text)
    expect(snapshot.items.some((i) => i.location === 'bank')).toBe(false)
    expect(snapshot.bankScannedAt).toBeUndefined()
  })

  it('never reports a bank that was not seen open', () => {
    const text = runAddon(`
      SlashCmdList.FOREVERGEAREXPORT()
      return ForeverGearExportDB.chars["Tester@Normal"].export
    `)
    const [snapshot] = parseImport(text)
    expect(snapshot.items.filter((i) => i.location === 'bank')).toHaveLength(0)
    expect(snapshot.bankScannedAt).toBeUndefined()
  })

  it('discards a bank recorded by an earlier version with the bank closed', () => {
    const text = runAddon(`
      ForeverGearExportDB.chars = { ["Tester@Normal"] = { bank = { { id = 13446, name = "x" } }, bankScannedAt = 5 } }
      SlashCmdList.FOREVERGEAREXPORT()
      return ForeverGearExportDB.chars["Tester@Normal"].export
    `)
    expect(parseImport(text)[0].bankScannedAt).toBeUndefined()
  })

  it('keeps the remembered bank after the bank is closed', () => {
    const text = runAddon(`
      MOCK_FIRE("BANKFRAME_OPENED")
      MOCK_FIRE("BANKFRAME_CLOSED")
      SlashCmdList.FOREVERGEAREXPORT()
      return ForeverGearExportDB.chars["Tester@Normal"].export
    `)
    const [snapshot] = parseImport(text)
    expect(snapshot.items.filter((i) => i.location === 'bank')).toHaveLength(1)
  })

  it('records the bank when only the modern banker event fires', () => {
    const text = runAddon(`
      MOCK_FIRE("PLAYER_INTERACTION_MANAGER_FRAME_SHOW", 8)
      SlashCmdList.FOREVERGEAREXPORT()
      return ForeverGearExportDB.chars["Tester@Normal"].export
    `)
    const [snapshot] = parseImport(text)
    expect(snapshot.items.filter((i) => i.location === 'bank')).toHaveLength(1)
  })

  it('ignores interaction events that are not the banker', () => {
    const text = runAddon(`
      MOCK_FIRE("PLAYER_INTERACTION_MANAGER_FRAME_SHOW", 5)
      SlashCmdList.FOREVERGEAREXPORT()
      return ForeverGearExportDB.chars["Tester@Normal"].export
    `)
    expect(parseImport(text)[0].bankScannedAt).toBeUndefined()
  })

  it('shows the export in the window', () => {
    const shown = runAddon(`
      SlashCmdList.FOREVERGEAREXPORT()
      for _, frame in ipairs(MOCK_FRAMES) do
        if type(frame.text) == "string" and frame.text:sub(1, 5) == "FGM1:" then return frame.text end
      end
      return "not shown"
    `)
    expect(parseImport(shown)).toHaveLength(1)
  })
})

describe('other import paths', () => {
  it('reads the SavedVariables file', () => {
    const exported = runAddon(withBank)
    const escaped = exported.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    const file = `\nForeverGearExportDB = {\n["chars"] = {\n["Tester@Normal"] = {\n["exportedAt"] = 1,\n["export"] = "${escaped}",\n},\n},\n}\n`
    const [snapshot] = parseImport(file)
    expect(snapshot.items).toHaveLength(6)
    expect(snapshot.items.find((i) => i.itemId === 18348)!.name).toBe('Quel\'Serrar "the High Blade"')
  })

  it('rejects text that is not an export', () => {
    expect(() => parseImport('hello')).toThrow(ImportError)
    expect(() => parseImport('WIM1:{"v":1,"char')).toThrow(/cut off/)
    expect(() => parseImport('WIM1:{"v":2}')).toThrow(/version 2/)
  })

  it('exports with the FGM1: prefix', () => {
    expect(runAddon(withBank).startsWith('FGM1:')).toBe(true)
    expect(sampleExport().startsWith('FGM1:')).toBe(true)
  })

  it('still reads exports made with the old WIM1: prefix', () => {
    const current = runAddon(withBank)
    const old = 'WIM1:' + current.slice(5)
    expect(parseImport(old, 1)).toEqual(parseImport(current, 1))
  })

  it('names the FGM1: prefix when the text is not an export', () => {
    expect(() => parseImport('hello')).toThrow(/FGM1:/)
  })

  it('parses the built-in sample', () => {
    const [snapshot] = parseImport(sampleExport())
    expect(snapshot.items.length).toBeGreaterThan(20)
    expect(new Set(snapshot.items.map((i) => i.uid)).size).toBe(snapshot.items.length)
  })
})
