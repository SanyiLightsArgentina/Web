// Local stand-in for Supabase, so the admin and the price list can be seen without
// touching production. `npm run dev:mock` starts it and Vite in mock mode (.env.mock).
//
// - Login: any username and password signs in as an admin (fake session).
// - Price list, links, metrics, tracking and price-list photo uploads live in memory.
// - Everything else (catalog, site settings, existing photos) is read from the real
//   project with the anon key, so a write there is rejected by RLS and production
//   cannot change. The real URL and anon key come from .env.local, or from
//   SUPABASE_UPSTREAM_URL and SUPABASE_UPSTREAM_ANON_KEY.
import http from 'node:http'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { SAMPLE_ITEMS, SAMPLE_LINKS } from './fixtures.mjs'

const PORT = 8081
const ORIGIN = `http://127.0.0.1:${PORT}`
const DAY = 86_400_000

function readEnvLocal() {
  try {
    const text = fs.readFileSync(new URL('../../.env.local', import.meta.url), 'utf8')
    const get = (key) =>
      text
        .match(new RegExp(`^${key}=(.+)$`, 'm'))?.[1]
        .trim()
        .replaceAll(/^["']|["']$/g, '')
    return { url: get('VITE_PUBLIC_SUPABASE_URL'), key: get('VITE_PUBLIC_SUPABASE_ANON_KEY') }
  } catch {
    return {}
  }
}

const envLocal = readEnvLocal()
const UPSTREAM = (process.env.SUPABASE_UPSTREAM_URL ?? envLocal.url ?? '').replace(/\/$/, '')
const UPSTREAM_KEY = process.env.SUPABASE_UPSTREAM_ANON_KEY ?? envLocal.key ?? ''
if (UPSTREAM.includes('127.0.0.1') || UPSTREAM.includes('localhost')) {
  throw new Error(
    '.env.local points at a local server. Set the real project URL there, or SUPABASE_UPSTREAM_URL.',
  )
}

// Price list -----------------------------------------------------------------

let items = SAMPLE_ITEMS.map(
  (
    [sector, family, name, model, price_per, pack_type, pack_qty, pack_area, price, is_new, photo],
    index,
  ) => ({
    id: index + 1,
    sort: index + 1,
    sector,
    family,
    name,
    model,
    price,
    price_per,
    pack_type,
    pack_qty,
    pack_area,
    is_new,
    image: `${ORIGIN}/storage/v1/object/public/product-images/price-list/${photo}`,
  }),
)
let nextItemId = items.length + 1
const settings = {
  updated_on: new Date().toLocaleDateString('en-CA'),
  sectors: [...new Set(items.map((item) => item.sector))],
}
let links = SAMPLE_LINKS.map(({ label, days, revoked }) => ({
  id: crypto.randomUUID(),
  token: crypto.randomBytes(12).toString('base64url'),
  label,
  created_at: new Date(Date.now() - days * DAY).toISOString(),
  revoked_at: revoked ? new Date(Date.now() - DAY).toISOString() : null,
}))
const uploads = new Map()
const events = []

const toRow = ({ sort, ...row }) => row
const sorted = () => [...items].sort((a, b) => a.sort - b.sort || a.id - b.id)
const idFilter = (url) => (url.searchParams.get('id') ?? '').replace(/^eq\./, '')

const countEvents = (kind) => events.filter((event) => event.p_kind === kind).length
const encodeBase64Url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

// Metrics: fixed sample numbers plus whatever was tracked since the mock started.
function metrics(days = 30) {
  const daily = Array.from({ length: Math.min(Math.max(Number(days) || 30, 1), 90) }, (_, back) => {
    const views = Math.round(48 + 18 * Math.sin(back / 3) + ((back * 7) % 11))
    return {
      day: new Date(Date.now() - back * DAY).toLocaleDateString('en-CA'),
      views: views + (back === 0 ? countEvents('page_view') : 0),
      visitors: Math.round(views * 0.45),
    }
  }).reverse()
  const searches = new Map([
    ['beam 260', { query: 'beam 260', count: 14, results: 3 }],
    ['par led ip65', { query: 'par led ip65', count: 9, results: 6 }],
  ])
  for (const event of events.filter((event) => event.p_kind === 'search' && event.p_query)) {
    const seen = searches.get(event.p_query) ?? {
      query: event.p_query,
      count: 0,
      results: event.p_results ?? 0,
    }
    searches.set(event.p_query, { ...seen, count: seen.count + 1 })
  }
  return {
    totals: {
      product_views: 142 + countEvents('product_view'),
      price_item_views: 89 + countEvents('price_item_view'),
      searches: 48 + countEvents('search'),
      price_list_views: 31 + countEvents('price_list_view'),
      whatsapp_clicks: 19 + countEvents('whatsapp_click'),
      quote_adds: 27 + countEvents('quote_add'),
      page_views: 1460 + countEvents('page_view'),
      visits: 412,
      visitors: 318,
    },
    daily,
    pages: [
      { page: 'product', views: 612 },
      { page: 'catalog', views: 401 },
      { page: 'home', views: 286 },
      { page: 'price_list', views: 74 },
      { page: 'videos', views: 41 },
    ],
    channels: [
      { channel: 'google', visits: 168 },
      { channel: 'direct', visits: 104 },
      { channel: 'instagram', visits: 61 },
      { channel: 'price_list', visits: 31 },
      { channel: 'whatsapp', visits: 14 },
    ],
    top_categories: [
      { label: 'Moving Heads', views: 214 },
      { label: 'Láser', views: 133 },
      { label: 'Pantallas LED', views: 97 },
    ],
    top_products: items
      .slice(0, 5)
      .map((item, index) => ({ label: item.model, views: 34 - index * 5, quote_adds: 8 - index })),
    top_price_items: items
      .slice(0, 5)
      .map((item, index) => ({ label: `${item.name} · ${item.model}`, views: 24 - index * 3 })),
    top_searches: [...searches.values()].sort((a, b) => b.count - a.count),
    empty_searches: [
      { query: 'consola ma3', count: 6 },
      { query: 'truss cuadrado', count: 3 },
    ],
    links: links.map((link, index) => ({
      link_id: link.id,
      opens: [18, 13, 6, 2][index] ?? 1,
      visitors: [7, 5, 2, 1][index] ?? 1,
      item_views: [52, 37, 11, 3][index] ?? 0,
      product_views: [14, 9, 1, 0][index] ?? 0,
      whatsapp_clicks: [6, 3, 0, 0][index] ?? 0,
      last_seen: new Date().toISOString(),
      top_items: items.slice(index, index + 3).map((item, rank) => ({
        label: `${item.name} · ${item.model}`,
        source: rank === 2 ? 'web' : 'lista',
        views: 12 - rank * 3,
      })),
      searches: [{ query: 'beam 260', count: 5 }],
    })),
  }
}

// Auth: a fake admin session. supabase-js only stores and replays it.
function session() {
  const user = {
    id: '00000000-0000-4000-8000-000000000001',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'demo@panel.sanyilights.invalid',
    app_metadata: { role: 'admin', username: 'demo' },
    user_metadata: {},
    created_at: new Date().toISOString(),
  }
  const expiresAt = Math.floor(Date.now() / 1000) + 24 * 3600
  const accessToken = [
    encodeBase64Url({ alg: 'HS256', typ: 'JWT' }),
    encodeBase64Url({
      sub: user.id,
      role: 'authenticated',
      app_metadata: user.app_metadata,
      exp: expiresAt,
    }),
    'mock',
  ].join('.')
  return {
    access_token: accessToken,
    token_type: 'bearer',
    expires_in: 24 * 3600,
    expires_at: expiresAt,
    refresh_token: 'mock-refresh',
    user,
  }
}

// Server ---------------------------------------------------------------------

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(data === undefined ? '' : JSON.stringify(data))
}

const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
const readJson = async (req) => JSON.parse((await readBody(req)).toString('utf8') || '{}')

// supabase-js uploads a Blob as multipart/form-data; keep only the file part.
function fileFrom(body, contentType) {
  const boundary = /boundary=(.+)$/.exec(contentType ?? '')?.[1]
  if (!boundary) {
    return { type: contentType || 'application/octet-stream', data: body }
  }
  const part = body
    .toString('latin1')
    .split(`--${boundary}`)
    .find((chunk) => /content-type: image\//i.test(chunk))
  if (!part) {
    return { type: 'application/octet-stream', data: Buffer.alloc(0) }
  }
  const start = part.indexOf('\r\n\r\n') + 4
  return {
    type: /content-type: ([^\r\n]+)/i.exec(part)[1],
    data: Buffer.from(part.slice(start, part.length - 2), 'latin1'),
  }
}

async function handle(req, res, url) {
  const { pathname: path } = url
  const method = req.method ?? 'GET'

  if (path === '/auth/v1/token' && method === 'POST') {
    return send(res, 200, session())
  }
  if (path === '/auth/v1/user') {
    return send(res, 200, session().user)
  }
  if (path === '/auth/v1/logout') {
    return send(res, 204)
  }

  if (path === '/rest/v1/rpc/get_price_list' && method === 'POST') {
    const body = await readJson(req)
    const link = links.find((entry) => entry.token === body.p_token && !entry.revoked_at)
    if (!link) {
      return send(res, 200, null)
    }
    events.push({ p_kind: 'price_list_view', p_token: link.token })
    return send(res, 200, { ...settings, items: sorted().map(toRow) })
  }
  if (path === '/rest/v1/rpc/replace_price_list' && method === 'POST') {
    const body = await readJson(req)
    items = (body.p_items ?? []).map((item, index) => ({
      ...item,
      id: index + 1,
      sort: index + 1,
      price: item.price === null || item.price === undefined ? null : Number(item.price),
    }))
    nextItemId = items.length + 1
    if (body.p_updated_on) {
      settings.updated_on = body.p_updated_on
    }
    if (Array.isArray(body.p_sectors)) {
      settings.sectors = body.p_sectors
    }
    return send(res, 200, items.length)
  }
  if (path === '/rest/v1/rpc/track_site_event' && method === 'POST') {
    events.push(await readJson(req))
    return send(res, 200, null)
  }
  if (path === '/rest/v1/rpc/site_metrics' && method === 'POST') {
    return send(res, 200, metrics((await readJson(req)).p_days))
  }

  if (path === '/rest/v1/price_list_items') {
    if (method === 'GET') {
      return send(res, 200, sorted().map(toRow))
    }
    if (method === 'POST') {
      for (const row of [await readJson(req)].flat()) {
        const id = nextItemId++
        items.push({ ...row, id, sort: row.sort ?? id })
      }
      return send(res, 201, null)
    }
    if (method === 'PATCH') {
      const id = Number(idFilter(url)),
        patch = await readJson(req)
      items = items.map((item) => (item.id === id ? { ...item, ...patch, id } : item))
      return send(res, 204)
    }
    if (method === 'DELETE') {
      items = items.filter((item) => item.id !== Number(idFilter(url)))
      return send(res, 204)
    }
  }
  if (path === '/rest/v1/price_list_settings') {
    if (method === 'GET') {
      return send(res, 200, settings)
    }
    Object.assign(settings, [await readJson(req)].flat()[0])
    return send(res, 200, settings)
  }
  if (path === '/rest/v1/price_list_links') {
    if (method === 'GET') {
      return send(
        res,
        200,
        [...links].sort((a, b) => b.created_at.localeCompare(a.created_at)),
      )
    }
    if (method === 'POST') {
      const row = [await readJson(req)].flat()[0]
      const link = {
        id: crypto.randomUUID(),
        token: crypto.randomBytes(12).toString('base64url'),
        label: String(row?.label ?? '').trim(),
        created_at: new Date().toISOString(),
        revoked_at: null,
      }
      links.unshift(link)
      return send(res, 201, link)
    }
    if (method === 'PATCH') {
      const { revoked_at } = await readJson(req)
      links = links.map((link) =>
        link.id === idFilter(url) ? { ...link, revoked_at: revoked_at ?? null } : link,
      )
      return send(res, 204)
    }
    if (method === 'DELETE') {
      links = links.filter((link) => link.id !== idFilter(url))
      return send(res, 204)
    }
  }

  const upload = path.match(/^\/storage\/v1\/object\/product-images\/(price-list\/.+)$/)
  if (upload && method === 'POST') {
    uploads.set(upload[1], fileFrom(await readBody(req), req.headers['content-type']))
    return send(res, 200, { Key: `product-images/${upload[1]}` })
  }
  const download = uploads.get(path.replace('/storage/v1/object/public/product-images/', ''))
  if (download && method === 'GET') {
    res.writeHead(200, { 'Content-Type': download.type })
    return res.end(download.data)
  }

  return forward(req, res, url)
}

async function forward(req, res, url) {
  // Read-only: the anon key can still call production RPCs that write (track_site_event).
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(res, 403, {
      message: `El mock no escribe en producción (${req.method} ${url.pathname}).`,
    })
  }
  if (!UPSTREAM || !UPSTREAM_KEY) {
    return send(res, 502, {
      message: 'Sin proyecto real: completá .env.local o SUPABASE_UPSTREAM_URL/_ANON_KEY.',
    })
  }
  const headers = { ...req.headers, apikey: UPSTREAM_KEY, authorization: `Bearer ${UPSTREAM_KEY}` }
  for (const name of ['host', 'origin', 'referer', 'accept-encoding', 'content-length']) {
    delete headers[name]
  }
  const body = (method) => (method === 'GET' || method === 'HEAD' ? undefined : readBody(req))
  const upstream = await fetch(`${UPSTREAM}${url.pathname}${url.search}`, {
    method: req.method,
    headers,
    body: await body(req.method),
  })
  const responseHeaders = {}
  upstream.headers.forEach((value, name) => {
    if (
      ![
        'access-control-allow-origin',
        'content-encoding',
        'transfer-encoding',
        'content-length',
      ].includes(name)
    ) {
      responseHeaders[name] = value
    }
  })
  res.writeHead(upstream.status, responseHeaders)
  res.end(Buffer.from(await upstream.arrayBuffer()))
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', '*')
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Type')
  if (req.method === 'OPTIONS') {
    send(res, 204)
    return
  }
  void (async () => {
    try {
      await handle(req, res, new URL(req.url ?? '/', ORIGIN))
    } catch (error) {
      console.error('[dev-mock]', error)
      send(res, 500, { message: String(error) })
    }
  })()
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(
    `Supabase mock on ${ORIGIN} · ${items.length} sample items · reads ${UPSTREAM || '(no upstream)'}`,
  )
  console.log('Admin: http://localhost:8080/admin (any username and password)')
  console.log(`Price list: http://localhost:8080/lista/${links[0].token}`)
  if (process.argv.includes('--vite')) {
    // Exported shell variables beat .env files in Vite: pin the app to the mock.
    const env = {
      ...process.env,
      VITE_PUBLIC_SUPABASE_URL: ORIGIN,
      VITE_PUBLIC_SUPABASE_ANON_KEY: 'mock-anon-key',
    }
    const vite = spawn('npx', ['vite', '--mode', 'mock'], { stdio: 'inherit', env })
    const stop = (code) => {
      vite.kill()
      server.close()
      process.exit(code ?? 0)
    }
    process.on('SIGINT', () => stop(0))
    process.on('SIGTERM', () => stop(0))
    vite.on('exit', (code, signal) => stop(signal ? 1 : code))
    vite.on('error', (error) => {
      console.error('[dev-mock] could not start Vite:', error.message)
      stop(1)
    })
  }
})
