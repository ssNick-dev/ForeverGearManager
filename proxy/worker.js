// WIM model proxy: a small Cloudflare Worker that lets the static WIM site
// load Wowhead's 3D model viewer and read a character's look from Blizzard.
//
//   GET /modelviewer/<path>            Wowhead model files (wow.zamimg.com), with CORS
//   GET /env                           which Wowhead model folders exist for Forever
//   GET /items?ids=1,2,3               item display IDs from Wowhead's Forever database
//   GET /character/<region>/<realm>/<name>
//                                      race, gender, customizations and shown items
//                                      from Blizzard's profile API (profile-forever-<region>)
//
// Nothing here invents a value: every number is passed through from Wowhead or
// Blizzard, and anything that cannot be found comes back as an error.

const ZAM = 'https://wow.zamimg.com/modelviewer/'
const WOWHEAD_ITEM = 'https://www.wowhead.com/forever/item='
// Folders to look for on wow.zamimg.com. Wowhead has not published which one
// Forever uses, so /env checks them instead of assuming.
const ENV_CANDIDATES = ['forever', 'classicplus', 'classic']
const REGIONS = new Set(['us', 'eu', 'kr', 'tw'])
const WEEK = 7 * 24 * 3600

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin')
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean)
    const originOk = !origin || allowed.includes('*') || allowed.includes(origin)
    const cors = {
      'Access-Control-Allow-Origin': originOk && origin ? origin : allowed[0] || '*',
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
      if (path === '/items') return await items(url.searchParams.get('ids') || '', cors, ctx)
      const m = path.match(/^\/character\/([a-z]{2})\/([^/]+)\/([^/]+)$/)
      if (m) return await character(m[1], decodeURIComponent(m[2]), decodeURIComponent(m[3]), env, cors, url.searchParams.has('debug'))
      return json({ error: 'Not found' }, 404, cors)
    } catch (err) {
      return json({ error: String(err && err.message ? err.message : err) }, 502, cors)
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
async function cachedFetch(upstream, ttl, ctx, init) {
  const cache = caches.default
  const key = new Request(upstream)
  const hit = await cache.match(key)
  if (hit) return hit
  const res = await fetch(upstream, init)
  if (res.ok) {
    const copy = new Response(res.body, res)
    copy.headers.set('Cache-Control', `public, max-age=${ttl}`)
    ctx.waitUntil(cache.put(key, copy.clone()))
    return copy
  }
  return res
}

async function modelFile(rest, cors, ctx) {
  if (rest.includes('..')) return json({ error: 'Bad path' }, 400, cors)
  const res = await cachedFetch(ZAM + rest, WEEK, ctx)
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
    const res = await cachedFetch(`${ZAM}${name}/viewer/viewer.min.js`, 24 * 3600, ctx)
    if (res.ok) found.push(name)
  }
  return json({ envs: found, checked: ENV_CANDIDATES }, 200, cors, { 'Cache-Control': 'public, max-age=3600' })
}

async function items(idsParam, cors, ctx) {
  const ids = [...new Set(idsParam.split(',').map((s) => s.trim()).filter((s) => /^\d{1,7}$/.test(s)))].slice(0, 40)
  if (!ids.length) return json({ error: 'Pass ids=1,2,3' }, 400, cors)
  const out = {}
  await Promise.all(
    ids.map(async (id) => {
      try {
        const res = await cachedFetch(`${WOWHEAD_ITEM}${id}&xml`, WEEK, ctx, {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; wim-model-proxy)' },
        })
        if (!res.ok) {
          out[id] = { error: `Wowhead answered ${res.status}` }
          return
        }
        const xml = await res.text()
        const display = xml.match(/displayId="(\d+)"/)
        const slot = xml.match(/<inventorySlot id="(\d+)"/)
        const name = xml.match(/<name><!\[CDATA\[(.*?)\]\]><\/name>/)
        out[id] = display
          ? { displayId: Number(display[1]), inventoryType: slot ? Number(slot[1]) : null, name: name ? name[1] : null }
          : { error: 'Wowhead has no display ID for this item' }
      } catch (err) {
        out[id] = { error: String(err) }
      }
    }),
  )
  return json({ items: out }, 200, cors, { 'Cache-Control': 'public, max-age=3600' })
}

// ---------------------------------------------------------------------------
// Blizzard profile API
// ---------------------------------------------------------------------------

let token = null // { value, expires }

async function blizzardToken(env) {
  if (token && token.expires > Date.now() + 60_000) return token.value
  if (!env.BLIZZARD_CLIENT_ID || !env.BLIZZARD_CLIENT_SECRET) {
    throw new Error('The proxy has no Blizzard API key yet (BLIZZARD_CLIENT_ID / BLIZZARD_CLIENT_SECRET)')
  }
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

function slug(s) {
  return s.trim().toLowerCase().replace(/['’]/g, '').replace(/\s+/g, '-')
}

async function character(region, realm, name, env, cors, debug) {
  if (!REGIONS.has(region)) return json({ error: `Unknown region ${region}` }, 400, cors)
  const access = await blizzardToken(env)
  const n = encodeURIComponent(name.trim().toLowerCase())
  const r = encodeURIComponent(slug(realm))
  // Forever's character path is not documented; try the known shapes in turn
  // and report which one answered.
  const candidates = [`${r}/${n}`, `${n}`, `${n}-${r}`]
  const tried = []
  for (const c of candidates) {
    const url = `https://${region}.api.blizzard.com/profile/wow/character/${c}/appearance?namespace=profile-forever-${region}&locale=en_US`
    const res = await fetch(url, { headers: { Authorization: `Bearer ${access}` } })
    tried.push({ path: c, status: res.status })
    if (!res.ok) continue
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
    return json(body, 200, cors)
  }
  return json(
    {
      error:
        'Blizzard did not find this character. It needs to be level 10+, logged out once since changes, and the Battle.net privacy option "Community Sites and Apps" must be on.',
      tried,
    },
    404,
    cors,
  )
}
