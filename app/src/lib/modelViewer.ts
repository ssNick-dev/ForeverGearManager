// 3D character model, drawn by Wowhead's model viewer (ZamModelViewer).
//
// The site is static, so it cannot read Wowhead's model files or Blizzard's
// API directly. Both go through a small Cloudflare Worker (see /proxy in the
// repository). Every number used here comes from one of three places:
//   - Blizzard's profile API: race, gender, face/hair/skin choices, shown items
//   - Blizzard's game data API: item display IDs and inventory types, with
//     Wowhead's Forever item database as a fallback
//   - the addon export: race token and equipped item IDs, as a fallback
// Nothing is guessed. Anything that cannot be found is reported to the user.

import type { Snapshot } from './types'

const PROXY_KEY = 'wim.modelProxy'
const REGION_KEY = 'wim.modelRegion'
const ENV_KEY = 'wim.modelEnv'

export type Region = 'us' | 'eu' | 'kr' | 'tw'
export const REGIONS: Region[] = ['us', 'eu', 'kr', 'tw']

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null) {
  try {
    if (value) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
  } catch {
    // A preference only.
  }
}

export function getProxyUrl(): string | null {
  const stored = read(PROXY_KEY)
  const built = (import.meta.env.VITE_MODEL_PROXY as string | undefined) || null
  return (stored || built)?.replace(/\/+$/, '') || null
}
export const setProxyUrl = (url: string | null) => write(PROXY_KEY, url?.trim().replace(/\/+$/, '') || null)
export const getRegion = (): Region => (REGIONS as string[]).includes(read(REGION_KEY) ?? '') ? (read(REGION_KEY) as Region) : 'us'
export const setRegion = (r: Region) => write(REGION_KEY, r)
export const getEnvOverride = () => read(ENV_KEY)
export const setEnvOverride = (env: string | null) => write(ENV_KEY, env)

// ---------------------------------------------------------------------------
// Proxy calls
// ---------------------------------------------------------------------------

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url).catch(() => {
    throw new Error(`Could not reach the model proxy at ${new URL(url).origin}. Check the address, or that the Worker is deployed.`)
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(body.error || `Request failed (${res.status})`), { body })
  return body as T
}

/** Wowhead model folders that exist for Forever, as the proxy found them. */
export async function findEnvs(proxy: string): Promise<string[]> {
  const body = await getJson<{ envs: string[] }>(`${proxy}/env`)
  return body.envs
}

export interface Customization {
  optionId: number
  optionName?: string
  choiceId: number
  choiceName?: string | null
}

export interface ArmoryLook {
  path: string
  raceId: number | null
  raceName: string | null
  gender: 'MALE' | 'FEMALE' | null
  customizations: Customization[]
  items: { slot: string; itemId: number; enchant: number }[]
}

export function fetchLook(proxy: string, region: Region, realm: string, name: string): Promise<ArmoryLook> {
  return getJson(`${proxy}/character/${region}/${encodeURIComponent(realm)}/${encodeURIComponent(name)}`)
}

export interface ItemDisplay {
  displayId?: number
  inventoryType?: number | null
  name?: string | null
  source?: 'blizzard' | 'wowhead'
  error?: string
}

export async function fetchDisplays(proxy: string, ids: number[], region: Region): Promise<Record<string, ItemDisplay>> {
  if (!ids.length) return {}
  const body = await getJson<{ items: Record<string, ItemDisplay> }>(`${proxy}/items?ids=${ids.join(',')}&region=${region}`)
  return body.items
}

// ---------------------------------------------------------------------------
// What to put on the model
// ---------------------------------------------------------------------------

/**
 * Blizzard playable race IDs (ChrRaces), keyed by the race token the addon
 * exports from UnitRace. These are the game's own IDs, the same ones the
 * profile API returns as playable_race.id.
 */
export const RACE_IDS: Record<string, number> = {
  Human: 1,
  Orc: 2,
  Dwarf: 3,
  NightElf: 4,
  Scourge: 5,
  Tauren: 6,
  Gnome: 7,
  Troll: 8,
}

/** Game inventory type numbers (Enum.InventoryType; Wowhead XML inventorySlot uses the same). */
const INVTYPE = {
  ONE_HAND: 13,
  SHIELD: 14,
  RANGED: 15,
  TWO_HAND: 17,
  MAIN_HAND: 21,
  OFF_HAND: 22,
  HOLDABLE: 23,
}

/** Slots that do not show on a character model. */
const HIDDEN_SLOTS = new Set(['NECK', 'FINGER_1', 'FINGER_2', 'TRINKET_1', 'TRINKET_2', 'RANGED'])

/** Equipped inventory slot number (GetInventoryItemLink) to the API's slot type. */
const SLOT_BY_NUMBER: Record<number, string> = {
  1: 'HEAD', 2: 'NECK', 3: 'SHOULDER', 4: 'SHIRT', 5: 'CHEST', 6: 'WAIST', 7: 'LEGS', 8: 'FEET',
  9: 'WRIST', 10: 'HANDS', 11: 'FINGER_1', 12: 'FINGER_2', 13: 'TRINKET_1', 14: 'TRINKET_2',
  15: 'BACK', 16: 'MAIN_HAND', 17: 'OFF_HAND', 18: 'RANGED', 19: 'TABARD',
}

export interface ShownItem {
  slot: string
  itemId: number
}

/** Equipped items from the export, by API slot type. Export uids look like "equipped:e:16". */
export function exportedItems(snapshot: Snapshot): ShownItem[] {
  const out: ShownItem[] = []
  for (const item of snapshot.items) {
    if (item.location !== 'equipped') continue
    const n = Number(item.uid.split(':')[2])
    const slot = SLOT_BY_NUMBER[n]
    if (slot) out.push({ slot, itemId: item.itemId })
  }
  return out
}

export function visibleItems(items: ShownItem[]): ShownItem[] {
  return items.filter((i) => !HIDDEN_SLOTS.has(i.slot))
}

/**
 * The viewer places gear by inventory type. Weapons also need to know which
 * hand they are in, so a one-hander in the off hand goes to the off-hand
 * position rather than the main hand.
 */
export function viewerSlot(slot: string, inventoryType: number): number {
  if (slot === 'MAIN_HAND' && [INVTYPE.ONE_HAND, INVTYPE.MAIN_HAND].includes(inventoryType)) return INVTYPE.MAIN_HAND
  if (slot === 'OFF_HAND' && [INVTYPE.ONE_HAND, INVTYPE.OFF_HAND].includes(inventoryType)) return INVTYPE.OFF_HAND
  return inventoryType
}

// ---------------------------------------------------------------------------
// Loading Wowhead's viewer
// ---------------------------------------------------------------------------

interface ZamViewer {
  method?: (name: string, ...args: unknown[]) => unknown
  destroy?: () => void
}

declare global {
  interface Window {
    jQuery?: unknown
    $?: unknown
    WH?: Record<string, unknown>
    CONTENT_PATH?: string
    ZamModelViewer?: new (options: Record<string, unknown>) => ZamViewer
  }
}

let loading: Promise<void> | null = null
let loadedFrom: string | null = null

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script')
    el.src = src
    el.async = true
    el.onload = () => resolve()
    el.onerror = () => reject(new Error(`Could not load ${src}`))
    document.head.appendChild(el)
  })
}

export function contentPath(proxy: string, env: string) {
  return `${proxy}/modelviewer/${env}/`
}

/** Loads jQuery and Wowhead's viewer script once. */
export function loadViewer(proxy: string, env: string): Promise<void> {
  const from = contentPath(proxy, env)
  if (loading && loadedFrom === from) return loading
  if (loadedFrom && loadedFrom !== from) {
    // The viewer script keeps global state; a different folder needs a reload.
    return Promise.reject(new Error('Reload the page to switch model data folders.'))
  }
  loadedFrom = from
  loading = (async () => {
    if (!window.jQuery) {
      const jq = (await import('jquery')).default
      window.jQuery = jq
      window.$ = jq
    }
    window.CONTENT_PATH = from
    window.WH ??= {
      debug: () => {},
      defaultAnimation: 'Stand',
      WebP: { getImageExtension: () => '.webp' },
    }
    await loadScript(`${from}viewer/viewer.min.js`)
    if (!window.ZamModelViewer) throw new Error('Wowhead viewer script loaded but did not start')
  })()
  loading.catch(() => {
    loading = null
    loadedFrom = null
  })
  return loading
}

/** Default look for a race and gender: the first choice of each option, from Wowhead's own data. */
export async function defaultCustomizations(proxy: string, env: string, raceId: number, gender: number): Promise<Customization[]> {
  const body = await getJson<{ Options?: { Id: number; Name: string; Choices: { Id: number }[] }[]; data?: unknown }>(
    `${contentPath(proxy, env)}meta/charactercustomization/${raceId * 2 - 1 + gender}.json`,
  )
  const data = (body.data ?? body) as { Options?: { Id: number; Name: string; Choices: { Id: number }[] }[] }
  return (data.Options ?? [])
    .filter((o) => o.Choices?.length)
    .map((o) => ({ optionId: o.Id, optionName: o.Name, choiceId: o.Choices[0].Id }))
}

export interface ModelSpec {
  raceId: number
  /** 0 male, 1 female, as the viewer's model ID expects (race * 2 - 1 + gender). */
  gender: 0 | 1
  customizations: Customization[]
  /** [viewer slot, display ID] pairs. */
  items: [number, number][]
}

export function createModel(proxy: string, env: string, container: HTMLElement, spec: ModelSpec): ZamViewer {
  const jq = window.jQuery as (el: HTMLElement) => unknown
  container.innerHTML = ''
  const aspect = container.clientWidth / Math.max(1, container.clientHeight)
  const options: Record<string, unknown> = {
    type: 2,
    contentPath: contentPath(proxy, env),
    container: jq(container),
    aspect,
    hd: true,
    items: spec.items,
    models: { id: spec.raceId * 2 - 1 + spec.gender, type: 16 },
  }
  if (spec.customizations.length) {
    options.charCustomization = { options: spec.customizations.map((c) => ({ optionId: c.optionId, choiceId: c.choiceId })) }
  }
  if (env !== 'live') Object.assign(options, { dataEnv: env, env, gameDataEnv: env })
  return new window.ZamModelViewer!(options)
}
