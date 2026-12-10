import { useEffect, useState } from 'react'

// Item art is not bundled with the app. Icon names are looked up by item ID
// from Wowhead's public tooltip service and cached in this browser. If the
// lookup fails the tile falls back to a plain slot label, so icons are a
// nicety and never block anything. Only item IDs are sent.
const TOOLTIP_URL = 'https://nether.wowhead.com/forever/tooltip/'
const IMAGE_URL = 'https://wow.zamimg.com/images/wow/icons/large/'
const CACHE_KEY = 'wim.icons.v1'
const MAX_PARALLEL = 4

const names: Record<string, string> = readCache()
// Keys are item ids as they always were; a spell's key is its id with an "s" in front.
type Key = number | string
const failed = new Set<Key>()
const waiting = new Map<Key, ((name: string | null) => void)[]>()
const queue: Key[] = []
const pathOf = (key: Key) => (typeof key === 'string' ? `spell/${key.slice(1)}` : `item/${key}`)
let running = 0
let consecutiveFailures = 0

function readCache(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}')
  } catch {
    return {}
  }
}

function pump() {
  // After repeated failures assume the service is unreachable and stop asking.
  while (running < MAX_PARALLEL && queue.length > 0 && consecutiveFailures < 8) {
    const id = queue.shift()!
    running++
    fetch(TOOLTIP_URL + pathOf(id))
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((body: { icon?: string }) => {
        if (!body.icon) throw new Error('no icon')
        names[id] = body.icon
        consecutiveFailures = 0
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(names))
        } catch {
          // Storage full or unavailable: keep the in-memory copy.
        }
        settle(id, body.icon)
      })
      .catch(() => {
        failed.add(id)
        consecutiveFailures++
        settle(id, null)
      })
      .finally(() => {
        running--
        pump()
      })
  }
}

function settle(id: Key, name: string | null) {
  for (const resolve of waiting.get(id) ?? []) resolve(name)
  waiting.delete(id)
}

function lookup(id: Key): Promise<string | null> {
  return new Promise((resolve) => {
    const list = waiting.get(id)
    if (list) {
      list.push(resolve)
      return
    }
    waiting.set(id, [resolve])
    queue.push(id)
    pump()
  })
}

/** URL of a spell's icon, looked up by spell id; null while unknown, unavailable or not asked for. */
export function useSpellIconUrl(spellId: number | undefined): string | null {
  return useKeyIconUrl(spellId === undefined ? undefined : `s${spellId}`)
}

/** URL of the item's icon, or null while unknown or unavailable. */
export function useIconUrl(itemId: number): string | null {
  return useKeyIconUrl(itemId)
}

function useKeyIconUrl(itemId: Key | undefined): string | null {
  const [name, setName] = useState<string | null>(itemId === undefined ? null : (names[itemId] ?? null))
  useEffect(() => {
    if (itemId === undefined) {
      setName(null)
      return
    }
    if (names[itemId]) {
      setName(names[itemId])
      return
    }
    setName(null)
    if (failed.has(itemId)) return
    let live = true
    lookup(itemId).then((found) => {
      if (live) setName(found)
    })
    return () => {
      live = false
    }
  }, [itemId])
  return name ? `${IMAGE_URL}${name}.jpg` : null
}
