import { enchantStats as readEnchant, fromGameStats, fromTooltip, slotFor, tooltipOnly } from './stats'
import type { AuraInfo, ItemInstance, Location, Snapshot, StatSource, TalentPoint } from './types'

// FGM1: is what the addon writes since 0.1.6. WIM1: is the old name, still read.
const PREFIXES = ['FGM1:', 'WIM1:']

function prefixOf(text: string): string | undefined {
  return PREFIXES.find((p) => text.startsWith(p))
}

export class ImportError extends Error {}

/**
 * Accepts either the string copied from the addon window or the contents of
 * the addon's SavedVariables file, and returns one snapshot per character.
 */
export function parseImport(text: string, now = Date.now()): Snapshot[] {
  const exports = extractExports(text)
  if (exports.length === 0) {
    throw new ImportError(
      'That does not look like a Forever Gear Export. Copy the whole string from the /fge window, starting with FGM1:',
    )
  }
  return exports.map((raw) => toSnapshot(raw, now))
}

function extractExports(text: string): string[] {
  const trimmed = text.trim()
  if (prefixOf(trimmed)) return [trimmed]

  // SavedVariables file: pull every ["export"] = "..." Lua string.
  const found: string[] = []
  const pattern = /\["export"\]\s*=\s*"((?:[^"\\]|\\[\s\S])*)"/g
  for (const match of trimmed.matchAll(pattern)) {
    const value = unescapeLua(match[1])
    if (prefixOf(value)) found.push(value)
  }
  return found
}

function unescapeLua(s: string): string {
  // Lua writes non-ASCII as raw bytes or \ddd decimal escapes of UTF-8 bytes.
  const bytes: number[] = []
  const encoder = new TextEncoder()
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch !== '\\') {
      bytes.push(...encoder.encode(ch))
      continue
    }
    const next = s[++i]
    const digits = s.slice(i).match(/^\d{1,3}/)
    if (digits) {
      bytes.push(Number(digits[0]))
      i += digits[0].length - 1
    } else if (next === 'n' || next === '\n') bytes.push(10)
    else if (next === 'r') bytes.push(13)
    else if (next === 't') bytes.push(9)
    else if (next !== undefined) bytes.push(...encoder.encode(next))
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

interface RawItem {
  id?: number
  link?: string
  name?: string
  quality?: number
  ilvl?: number
  minLevel?: number
  equipLoc?: string
  icon?: number
  classID?: number
  subclassID?: number
  count?: number
  bag?: number
  slot?: number
  stats?: Record<string, number>
  tip?: string[] | Record<string, string>
}

function toSnapshot(raw: string, now: number): Snapshot {
  let data: Record<string, unknown>
  try {
    data = JSON.parse(raw.slice(prefixOf(raw)!.length))
  } catch {
    throw new ImportError('The export string is cut off or damaged. Copy it again with Ctrl+A then Ctrl+C in the /fge window.')
  }
  if (data.v !== 1) {
    throw new ImportError(`This export is format version ${String(data.v)}, which this version of the app cannot read.`)
  }
  const character = data.character as Snapshot['character'] | undefined
  if (!character?.key) throw new ImportError('The export has no character information.')

  const items: ItemInstance[] = [
    ...toItems(data.equipped, 'equipped'),
    ...toItems(data.bags, 'bags'),
    ...toItems(data.bank, 'bank'),
  ]
  const exportedAt = Number(data.exportedAt) || Math.floor(now / 1000)
  return {
    uid: `${character.key}|${exportedAt}`,
    character: normalizeCharacter({ ...character, name: character.name || character.key.split('@')[0] }),
    sheet: (data.sheet as Record<string, unknown>) ?? {},
    items,
    ...(Array.isArray(data.talents) ? { talents: toTalents(data.talents) } : {}),
    ...(Array.isArray(data.auras) ? { auras: toAuras(data.auras) } : {}),
    exportedAt,
    bankScannedAt: typeof data.bankScannedAt === 'number' ? data.bankScannedAt : undefined,
    importedAt: now,
    pending: Number(data.pending) || 0,
    addonVersion: typeof data.addon === 'string' ? data.addon : undefined,
    meta: data.meta as Snapshot['meta'],
  }
}

const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined)
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)

function toTalents(list: unknown[]): TalentPoint[] {
  const out: TalentPoint[] = []
  for (const raw of list) {
    const row = raw as Record<string, unknown>
    const def = num(row?.def)
    const rank = num(row?.rank)
    // A talent is known either by its place in a tree or by its definition id.
    const tab = num(row?.tab) ?? (def !== undefined ? 0 : undefined)
    const name = str(row?.name) ?? (def !== undefined ? `Talent ${def}` : undefined)
    if (tab === undefined || name === undefined || rank === undefined) continue
    out.push({
      tab, name, rank, def, spellId: num(row.spellId),
      tabName: str(row.tabName), index: num(row.index), tier: num(row.tier), column: num(row.column), maxRank: num(row.maxRank),
    })
  }
  return out
}

function toAuras(list: unknown[]): AuraInfo[] {
  const out: AuraInfo[] = []
  for (const raw of list) {
    const row = raw as Record<string, unknown>
    if (!row || (num(row.id) === undefined && str(row.name) === undefined)) continue
    out.push({
      id: num(row.id), name: str(row.name), stacks: num(row.stacks),
      points: Array.isArray(row.points) ? row.points.filter((p): p is number => typeof p === 'number') : undefined,
    })
  }
  return out
}

function toItems(list: unknown, location: Location): ItemInstance[] {
  // An empty Lua table arrives as {} rather than [].
  const rows: RawItem[] = Array.isArray(list) ? list : list && typeof list === 'object' ? Object.values(list) : []
  const out: ItemInstance[] = []
  for (const row of rows) {
    if (!row || typeof row.id !== 'number') continue
    const tip = Array.isArray(row.tip) ? row.tip : row.tip ? Object.values(row.tip) : undefined
    let stats = fromGameStats(row.stats)
    let statSource: StatSource = 'game'
    if (Object.keys(stats).length === 0) {
      stats = fromTooltip(tip)
      statSource = Object.keys(stats).length > 0 ? 'tooltip' : 'none'
    } else {
      stats = { ...tooltipOnly(tip), ...stats }
    }
    const enchantStats = readEnchant(row.link, tip)
    out.push({
      uid: `${location}:${row.bag ?? 'e'}:${row.slot ?? out.length}`,
      itemId: row.id,
      link: row.link,
      name: row.name || `Item ${row.id}`,
      quality: typeof row.quality === 'number' ? row.quality : 1,
      ilvl: row.ilvl,
      minLevel: row.minLevel,
      equipLoc: row.equipLoc || undefined,
      slot: slotFor(row.equipLoc),
      classID: row.classID,
      subclassID: row.subclassID,
      iconId: row.icon,
      count: row.count ?? 1,
      location,
      stats,
      ...(Object.keys(enchantStats).length > 0 ? { enchantStats } : {}),
      statSource,
      tip,
    })
  }
  return out
}

/**
 * WoW Forever has no realms: a character has a first and a last name, and the
 * game hands the last name back where other versions hand back the realm
 * (the second value of UnitFullName), while GetRealmName is empty. The addon
 * builds its key as name@realm from GetRealmName, so a key that ends in "@"
 * marks such a character. Its "realm" is then its last name, and the last
 * name joins the key so two characters sharing a first name stay apart.
 * Also applied to snapshots stored before this was known.
 */
export function normalizeCharacter(character: Snapshot['character']): Snapshot['character'] {
  if (character.lastName !== undefined || !character.key.endsWith('@') || !character.realm) return character
  const { realm, ...rest } = character
  return { ...rest, lastName: realm, key: `${character.name} ${realm}@` }
}

/** The key a two-name character had before its last name was part of it. */
export function legacyKey(key: string): string | undefined {
  const match = key.match(/^(.+) [^ @]+@$/)
  return match ? `${match[1]}@` : undefined
}

/** "Randy Rage": first and last name where the character has both. */
export function fullName(character: Snapshot['character']): string {
  return character.lastName ? `${character.name} ${character.lastName}` : character.name
}
