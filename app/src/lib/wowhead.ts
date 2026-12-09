import { useSyncExternalStore } from 'react'

// Wowhead's own tooltip script, the way Wowhead asks fan sites to embed
// tooltips. It shows a tooltip for any link to a Wowhead item page. If the
// script cannot be loaded the app's own tooltip is used, so nothing depends
// on it. Only what the link itself says (item, enchant and suffix IDs) is
// sent to Wowhead.
const SCRIPT_URL = 'https://wow.zamimg.com/js/tooltips.js'
const ITEM_URL = 'https://www.wowhead.com/forever/item='

type State = 'idle' | 'loading' | 'ready' | 'failed'

let state: State = 'idle'
const listeners = new Set<() => void>()

function set(next: State) {
  state = next
  for (const listener of listeners) listener()
}

/** Starts loading the script once. Safe to call again. */
export function loadWowhead() {
  if (state !== 'idle' || typeof document === 'undefined') return
  // Links keep the app's own names, colours and icons.
  ;(window as unknown as Record<string, unknown>).whTooltips = {
    colorLinks: false,
    iconizeLinks: false,
    renameLinks: false,
  }
  const script = document.createElement('script')
  script.src = SCRIPT_URL
  script.async = true
  script.onload = () => set('ready')
  script.onerror = () => set('failed')
  set('loading')
  document.head.append(script)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** True once Wowhead's script is on the page and drawing item tooltips. */
export function useWowheadTooltips(): boolean {
  return useSyncExternalStore(subscribe, () => state === 'ready', () => false)
}

/**
 * Link attributes for an item. The game's item link carries the enchant and
 * random suffix, which are passed on so the tooltip shows this exact item.
 */
export function wowheadLink(itemId: number, gameLink?: string): { href: string; 'data-wowhead'?: string } {
  const parts = gameLink?.match(/item:([-\d:]*)/)?.[1].split(':') ?? []
  const params: string[] = []
  if (Number(parts[1]) > 0) params.push(`ench=${Number(parts[1])}`)
  if (parts[6] && Number(parts[6]) !== 0) params.push(`rand=${Number(parts[6])}`)
  return params.length > 0 ? { href: ITEM_URL + itemId, 'data-wowhead': params.join('&') } : { href: ITEM_URL + itemId }
}
