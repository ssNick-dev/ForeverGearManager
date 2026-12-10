import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ALL_SLOTS, candidates, equippedSet, SET_SLOTS } from '../engine/sets'
import { fullName, legacyKey, normalizeCharacter, parseImport } from '../lib/importer'
import { runAddon } from './runAddon'

describe('two-part names', () => {
  // What the live game exported (addon 0.1.5): GetRealmName was empty, so the key ends in "@",
  // and the second value of UnitFullName, which the addon stored as the realm, is the last name.
  const exported = { key: 'Randy@', name: 'Randy', realm: 'Rage', class: 'WARRIOR' }

  it('reads the last name out of an export from a game without realms', () => {
    const c = normalizeCharacter(exported)
    expect(c.lastName).toBe('Rage')
    expect(c.realm).toBeUndefined()
    expect(fullName(c)).toBe('Randy Rage')
    // Two characters sharing a first name stay apart.
    expect(c.key).toBe('Randy Rage@')
    expect(legacyKey(c.key)).toBe('Randy@')
    expect(normalizeCharacter(c)).toEqual(c)
  })

  it('leaves a character on a realm alone', () => {
    const c = { key: 'Tester@Normal', name: 'Tester', realm: 'Normal' }
    expect(normalizeCharacter(c)).toEqual(c)
    expect(fullName(c)).toBe('Tester')
    expect(legacyKey(c.key)).toBeUndefined()
  })
})

describe('shirt and tabard', () => {
  it('have their own slots on the frame, outside the slots that count', () => {
    expect(ALL_SLOTS.map((s) => s.id)).toEqual([...SET_SLOTS.map((s) => s.id), 'shirt', 'tabard'])
    expect(SET_SLOTS.some((s) => s.id === 'shirt' || s.id === 'tabard')).toBe(false)
  })

  it('are read from the equipped gear', () => {
    const live = parseImport(readFileSync(new URL('./fixtures/nightelf-warrior-60-v0.1.4.txt', import.meta.url), 'utf8'))[0]
    const worn = equippedSet(live)
    for (const id of ['shirt', 'tabard']) {
      const options = candidates(id, live.items)
      const equipped = options.find((i) => i.location === 'equipped')
      expect(worn[id], id).toBe(equipped?.uid)
    }
  })
})

describe('guild', () => {
  it('is exported by the addon', () => {
    const [snapshot] = parseImport(runAddon(`
      SlashCmdList.FOREVERGEAREXPORT()
      return ForeverGearExportDB.chars["Tester@Normal"].export
    `))
    expect(snapshot.character.guild).toBe('Test Guild')
    expect(snapshot.character.realm).toBe('Normal')
  })
})
