// WIM model proxy: a small Cloudflare Worker that lets the static WIM site
// load Wowhead's 3D model viewer and read a character's look from Blizzard.
//
//   GET /modelviewer/<path>            Wowhead model files (wow.zamimg.com), with CORS
//   GET /env                           which Wowhead model folders exist for Forever
//   GET /items?ids=1,2,3&region=us     item display IDs: Blizzard's game data API first,
//                                      Wowhead's Forever database only as a fallback
//   GET /character/<region>/<realm>/<name>
//                                      race, gender, customizations and shown items
//                                      from Blizzard's profile API (profile-forever-<region>)
//
// Nothing here invents a value: every number is passed through from Blizzard or
// Wowhead, and anything that cannot be found comes back as an error.
//
// Blizzard Developer API Terms of Use, as they apply here:
//   - The API key lives only in this Worker's secrets (2.12).
//   - Blizzard calls are capped per hour, far below the 36,000 limit, and
//     answers are cached so repeat views cost nothing (2.17).
//   - Blizzard data is kept at most CHARACTER_TTL / GAME_DATA_TTL, both far
//     inside the 30-day limit (2.18), and character answers tell browsers
//     not to store them at all.
//   - Nothing is logged or stored about who asked.

const ZAM = 'https://wow.zamimg.com/modelviewer/'
const WOWHEAD_ITEM = 'https://www.wowhead.com/forever/item='
// Folders to look for on wow.zamimg.com. Wowhead has not published which one
// Forever uses, so /env checks them instead of assuming.
const ENV_CANDIDATES = ['forever', 'classicplus', 'classic']
const REGIONS = new Set(['us', 'eu', 'kr', 'tw'])
const DAY = 24 * 3600
const MODEL_TTL = 7 * DAY // Wowhead model files
const GAME_DATA_TTL = 7 * DAY // Blizzard item and item-appearance data
const CHARACTER_TTL = 10 * 60 // Blizzard character appearance: 10 minutes
const DEFAULT_HOURLY_CAP = 3000 // Blizzard calls per hour per Worker instance

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin')
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean)
    const originOk = !origin || allowed.includes(origin)
    const cors = {
      'Access-Control-Allow-Origin': originOk && origin ? origin : allowed[0] || 'null',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': '*',
      Vary: 'Origin',
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (request.method !== 'GET') return json({ error: 'Only GET is supported' }, 405, cors)
    if (!originOk) return json({ error: `Origin ${origin} is not allowed` }, 403, cors)

    const url = new URL(request.url)
    const path = url.pathname
    try {
      if (path.startsWith('/modelviewer/')) return await modelFile(path.slice('/modelviewer/'.length) + url.search, cors, ctx)
      if (path === '/env') return await findEnvs(cors, ctx)
      if (path === '/items') {
        const region = url.searchParams.get('region') || 'us'
        return await items(url.searchParams.get('ids') || '', region, env, cors, ctx)
      }
      const m = path.match(/^\/character\/([a-z]{2})\/([^/]+)\/([^/]+)$/)
      if (m) return await character(m[1], decodeURIComponent(m[2]), decodeURIComponent(m[3]), env, cors, ctx, url.searchParams.has('debug'))
      return json({ error: 'Not found' }, 404, cors)
    } catch (err) {
      const status = err && err.status ? err.status : 502
      return json({ error: String(err && err.message ? err.message : err) }, status, cors)
    }
  },
}

function json(body, status, cors, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json', ...extra },
  })
}

/** Fetches through the Cloudflare cache, keeping good answers for `ttl` seconds. */
async function cachedFetch(upstream, ttl, ctx, init, onMiss) {
  const cache = caches.default
  const key = new Request(upstream)
  const hit = await cache.match(key)
  if (hit) return hit
  if (onMiss) onMiss()
  const res = await fetch(upstream, init)
  if (res.ok) {
    const copy = new Response(res.body, res)
    copy.headers.set('Cache-Control', `public, max-age=${ttl}`)
    copy.headers.delete('Set-Cookie')
    ctx.waitUntil(cache.put(key, copy.clone()))
    return copy
  }
  return res
}

async function modelFile(rest, cors, ctx) {
  if (rest.includes('..')) return json({ error: 'Bad path' }, 400, cors)
  const res = await cachedFetch(ZAM + rest, MODEL_TTL, ctx)
  const headers = new Headers(cors)
  for (const h of ['Content-Type', 'Content-Length', 'Cache-Control', 'ETag', 'Last-Modified']) {
    const v = res.headers.get(h)
    if (v) headers.set(h, v)
  }
  return new Response(res.body, { status: res.status, headers })
}

async function findEnvs(cors, ctx) {
  const found = []
  for (const name of ENV_CANDIDATES) {
    const res = await cachedFetch(`${ZAM}${name}/viewer/viewer.min.js`, DAY, ctx)
    if (res.ok) found.push(name)
  }
  return json({ envs: found, checked: ENV_CANDIDATES }, 200, cors, { 'Cache-Control': 'public, max-age=3600' })
}

// ---------------------------------------------------------------------------
// Blizzard API access
// ---------------------------------------------------------------------------

let token = null // { value, expires }
let usage = { start: 0, count: 0 }

/** Counts a Blizzard call against the hourly cap, refusing once it is reached. */
function spend(env) {
  const cap = Number(env.BLIZZARD_HOURLY_CAP) || DEFAULT_HOURLY_CAP
  const now = Date.now()
  if (now - usage.start > 3600_000) usage = { start: now, count: 0 }
  if (usage.count >= cap) {
    throw Object.assign(new Error('Too many lookups this hour; try again later.'), { status: 429 })
  }
  usage.count++
}

async function blizzardToken(env) {
  if (token && token.expires > Date.now() + 60_000) return token.value
  if (!env.BLIZZARD_CLIENT_ID || !env.BLIZZARD_CLIENT_SECRET) {
    throw new Error('The proxy has no Blizzard API key yet (BLIZZARD_CLIENT_ID / BLIZZARD_CLIENT_SECRET)')
  }
  spend(env)
  const res = await fetch('https://oauth.battle.net/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + btoa(`${env.BLIZZARD_CLIENT_ID}:${env.BLIZZARD_CLIENT_SECRET}`),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  })
  if (!res.ok) throw new Error(`Battle.net token request failed (${res.status})`)
  const body = await res.json()
  token = { value: body.access_token, expires: Date.now() + body.expires_in * 1000 }
  return token.value
}

/** GET a Blizzard API path, cached for `ttl` seconds. The token is never part of the cache key. */
async function blizzard(region, path, namespace, ttl, env, ctx) {
  const url = `https://${region}.api.blizzard.com${path}${path.includes('?') ? '&' : '?'}namespace=${namespace}-${region}&locale=en_US`
  const access = await blizzardToken(env)
  return cachedFetch(url, ttl, ctx, { headers: { Authorization: `Bearer ${access}` } }, () => spend(env))
}

// ---------------------------------------------------------------------------
// Item display IDs
// ---------------------------------------------------------------------------

/** Blizzard inventory_type.type to the game's Enum.InventoryType number. */
const INVENTORY_TYPE = {
  HEAD: 1, NECK: 2, SHOULDER: 3, BODY: 4, CHEST: 5, WAIST: 6, LEGS: 7, FEET: 8, WRIST: 9, HAND: 10,
  FINGER: 11, TRINKET: 12, WEAPON: 13, SHIELD: 14, RANGED: 15, CLOAK: 16, TWOHWEAPON: 17, BAG: 18,
  TABARD: 19, ROBE: 20, WEAPONMAINHAND: 21, WEAPONOFFHAND: 22, HOLDABLE: 23, AMMO: 24, THROWN: 25,
  RANGEDRIGHT: 26, QUIVER: 27, RELIC: 28,
}

async function fromBlizzard(id, region, env, ctx) {
  const itemRes = await blizzard(region, `/data/wow/item/${id}`, 'static-forever', GAME_DATA_TTL, env, ctx)
  if (!itemRes.ok) return { error: `Blizzard item lookup answered ${itemRes.status}` }
  const item = await itemRes.json()
  const appearanceId = item.appearances?.[0]?.id
  const inventoryType = INVENTORY_TYPE[item.inventory_type?.type] ?? null
  if (!appearanceId) return { error: 'Blizzard lists no appearance for this item', name: item.name ?? null, inventoryType }
  const appRes = await blizzard(region, `/data/wow/item-appearance/${appearanceId}`, 'static-forever', GAME_DATA_TTL, env, ctx)
  if (!appRes.ok) return { error: `Blizzard item-appearance lookup answered ${appRes.status}`, name: item.name ?? null, inventoryType }
  const appearance = await appRes.json()
  if (!appearance.item_display_info_id) return { error: 'Blizzard gave no display ID', name: item.name ?? null, inventoryType }
  return { displayId: appearance.item_display_info_id, inventoryType, name: item.name ?? null, source: 'blizzard' }
}

async function fromWowhead(id, ctx) {
  const res = await cachedFetch(`${WOWHEAD_ITEM}${id}&xml`, GAME_DATA_TTL, ctx, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; wim-model-proxy)' },
  })
  if (!res.ok) return { error: `Wowhead answered ${res.status}` }
  const xml = await res.text()
  const display = xml.match(/displayId="(\d+)"/)
  const slot = xml.match(/<inventorySlot id="(\d+)"/)
  const name = xml.match(/<name><!\[CDATA\[(.*?)\]\]><\/name>/)
  return display
    ? { displayId: Number(display[1]), inventoryType: slot ? Number(slot[1]) : null, name: name ? name[1] : null, source: 'wowhead' }
    : { error: 'Wowhead has no display ID for this item' }
}

async function items(idsParam, region, env, cors, ctx) {
  if (!REGIONS.has(region)) return json({ error: `Unknown region ${region}` }, 400, cors)
  const ids = [...new Set(idsParam.split(',').map((s) => s.trim()).filter((s) => /^\d{1,7}$/.test(s)))].slice(0, 40)
  if (!ids.length) return json({ error: 'Pass ids=1,2,3' }, 400, cors)
  const haveKey = !!(env.BLIZZARD_CLIENT_ID && env.BLIZZARD_CLIENT_SECRET)
  const out = {}
  await Promise.all(
    ids.map(async (id) => {
      let blizz = null
      try {
        if (haveKey) blizz = await fromBlizzard(id, region, env, ctx)
        if (blizz && blizz.displayId) {
          out[id] = blizz
          return
        }
        const wh = await fromWowhead(id, ctx)
        // Prefer Blizzard's inventory type and name where it had them.
        out[id] = wh.displayId
          ? { ...wh, inventoryType: blizz?.inventoryType ?? wh.inventoryType, name: blizz?.name ?? wh.name }
          : { error: [blizz?.error, wh.error].filter(Boolean).join('; '), name: blizz?.name ?? null }
      } catch (err) {
        out[id] = { error: String(err && err.message ? err.message : err) }
      }
    }),
  )
  return json({ items: out }, 200, cors, { 'Cache-Control': 'public, max-age=3600' })
}

// ---------------------------------------------------------------------------
// Character appearance
// ---------------------------------------------------------------------------

function slug(s) {
  return s.trim().toLowerCase().replace(/['’]/g, '').replace(/\s+/g, '-')
}

// Which path shape answered last, so later lookups try it first.
let workingShape = 0

async function character(region, realm, name, env, cors, ctx, debug) {
  if (!REGIONS.has(region)) return json({ error: `Unknown region ${region}` }, 400, cors)
  const n = encodeURIComponent(name.trim().toLowerCase())
  const r = encodeURIComponent(slug(realm))
  // Forever's character path is not documented; try the known shapes in turn
  // and report which one answered.
  const shapes = [`${r}/${n}`, `${n}`, `${n}-${r}`]
  const order = [workingShape, ...[0, 1, 2].filter((i) => i !== workingShape)]
  const tried = []
  const noStore = { 'Cache-Control': 'no-store' }
  for (const i of order) {
    const c = shapes[i]
    const res = await blizzard(region, `/profile/wow/character/${c}/appearance`, 'profile-forever', CHARACTER_TTL, env, ctx)
    tried.push({ path: c, status: res.status })
    if (!res.ok) continue
    workingShape = i
    const a = await res.json()
    const body = {
      path: c,
      raceId: a.playable_race?.id ?? null,
      raceName: a.playable_race?.name ?? null,
      gender: a.gender?.type ?? null,
      customizations: (a.customizations || []).map((x) => ({
        optionId: x.option?.id,
        optionName: x.option?.name,
        choiceId: x.choice?.id,
        choiceName: x.choice?.name ?? null,
      })),
      items: (a.items || []).map((x) => ({ slot: x.slot?.type, itemId: x.id, enchant: x.enchant || 0 })),
    }
    if (debug) body.raw = a
    return json(body, 200, cors, noStore)
  }
  return json(
    {
      error:
        'Blizzard did not find this character. It needs to be level 10+, logged out once since changes, and the Battle.net privacy option "Community Sites and Apps" must be on.',
      tried,
    },
    404,
    cors,
    noStore,
  )
}
