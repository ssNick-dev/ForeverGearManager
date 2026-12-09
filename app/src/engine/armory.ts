// Compares the app's totals with the official Armory, a second source that
// does not depend on the addon. The Armory shows a character without buffs
// but with talents, so the app's side is base + items + enchants + talents.
//
// Numbers reach the app in one of two ways, and neither is ever guessed:
// typed in by the player from their Armory page, or pasted as the JSON the
// Blizzard profile API returns (GET /profile/wow/character/{name}/statistics,
// namespace profile-forever-{region}). The API needs a client secret, so a
// static site cannot call it directly.
//
// The JSON field names below are the ones Blizzard documents for the WoW
// Classic character statistics resource
// (https://community.developer.battle.net/documentation/world-of-warcraft-classic/profile-apis).
// They have not yet been confirmed against a real Forever response; a field
// that is missing or shaped differently is skipped, never filled in.

import { equippedSet, statLines } from './sets'
import type { Check } from './validate'
import type { Snapshot } from '../lib/types'

/** Stats the Armory page shows, in its order. */
export const ARMORY_STATS: { stat: string; label: string; unit: '' | '%' }[] = [
  { stat: 'health', label: 'Health', unit: '' },
  { stat: 'strength', label: 'Strength', unit: '' },
  { stat: 'agility', label: 'Agility', unit: '' },
  { stat: 'stamina', label: 'Stamina', unit: '' },
  { stat: 'intellect', label: 'Intellect', unit: '' },
  { stat: 'spirit', label: 'Spirit', unit: '' },
  { stat: 'crit', label: 'Critical Strike', unit: '%' },
  { stat: 'armor', label: 'Armor', unit: '' },
  { stat: 'attackPower', label: 'Attack Power', unit: '' },
  { stat: 'defense', label: 'Defense', unit: '' },
  { stat: 'dodge', label: 'Dodge', unit: '%' },
  { stat: 'parry', label: 'Parry', unit: '%' },
  { stat: 'block', label: 'Block', unit: '%' },
]

/** An Armory value as entered: the text is kept so its precision is known. */
export type ArmoryValues = Record<string, string>

/** [stat, path to a number in the API response]. effective wins over a bare number. */
const API_FIELDS: [string, string[]][] = [
  ['health', ['health']],
  ['strength', ['strength', 'effective']],
  ['agility', ['agility', 'effective']],
  ['stamina', ['stamina', 'effective']],
  ['intellect', ['intellect', 'effective']],
  ['spirit', ['spirit', 'effective']],
  ['crit', ['melee_crit', 'value']],
  ['armor', ['armor', 'effective']],
  ['attackPower', ['attack_power']],
  ['defense', ['defense', 'effective']],
  ['dodge', ['dodge', 'value']],
  ['parry', ['parry', 'value']],
  ['block', ['block', 'value']],
]

/**
 * Reads the statistics JSON of the Blizzard profile API. Returns only the
 * stats found as numbers; throws when the text is not JSON at all.
 */
export function parseArmoryJson(text: string): ArmoryValues {
  const data = JSON.parse(text) as unknown
  const out: ArmoryValues = {}
  if (!data || typeof data !== 'object') return out
  for (const [stat, path] of API_FIELDS) {
    let node: unknown = data
    for (const key of path) node = node && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined
    if (typeof node === 'number' && Number.isFinite(node)) out[stat] = String(Math.round(node * 100) / 100)
  }
  return out
}

function decimals(text: string): number {
  const dot = text.indexOf('.')
  return dot < 0 ? 0 : text.length - dot - 1
}

/**
 * One check per Armory value entered. The Armory page rounds (it shows crit
 * as "14%"), so the app's number is rounded to the precision that was
 * entered before the two are compared.
 */
export function armoryChecks(snapshot: Snapshot, values: ArmoryValues): Check[] {
  const lines = statLines(equippedSet(snapshot), snapshot, { buffs: false })
  const out: Check[] = []
  for (const { stat, label, unit } of ARMORY_STATS) {
    const text = (values[stat] ?? '').replace(/[,%\s]/g, '')
    if (text === '' || !Number.isFinite(Number(text))) continue
    const line = lines.find((l) => l.stat === stat)
    if (!line || line.basis !== 'table') continue
    const places = Math.min(decimals(text), 2)
    const scale = 10 ** places
    const computed = Math.round(line.value * scale + 1e-9) / scale
    const game = Number(text)
    const residual = Math.round((game - computed) * 100) / 100
    out.push({
      group: 'armory',
      stat,
      label,
      computed,
      game,
      unit,
      status: residual === 0 ? 'match' : 'differs',
      residual,
      how: `Base + items + enchants + talents, no buffs${places < 2 && unit === '%' ? `; app value ${line.value.toFixed(2)}% rounded as the Armory shows it` : ''}`,
    })
  }
  return out
}
