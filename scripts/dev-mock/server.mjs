// Local stand-in for Supabase, so the admin and the price list can be seen without
// touching production. `bun run dev:mock` starts it and Vite in mock mode (.env.mock).
//
// - Ports: 8081 (mock) and 8080 (Vite), or free ones when those are taken; set
//   DEV_MOCK_PORT / DEV_MOCK_VITE_PORT to pin them. The running instance writes its pid
//   and URLs to .dev-mock.json at the repo root; `bun run dev:mock --stop` stops only
//   this checkout's instance.
//
// - Login: any username and password signs in as an admin (fake session); a username
//   that starts with "vendedor", or one created in Vendedores, signs in as a seller (at
//   /vendedores), who only sees the "vendedor" links. Seller accounts (Vendedores) also live in memory.
// - Price list, links, metrics, tracking and price-list photo uploads live in memory.
// - Everything else (catalog, site settings) is read from the real project with the
//   anon key, so a write there is rejected by RLS and production cannot change. Public
//   Storage URLs in those responses are rewritten to this local mock and served from a
//   shared disk cache (or local stubs when DEV_MOCK_STORAGE=stub) so repeated or
//   cache-disabled runs do not burn production Supabase Cached Egress. The real URL and
//   anon key come from .env.local (this checkout's, or the main checkout's when this is
//   a git worktree), or from SUPABASE_UPSTREAM_URL and SUPABASE_UPSTREAM_ANON_KEY.
import http from 'node:http'
import net from 'node:net'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { SAMPLE_ITEMS, SAMPLE_LINKS } from './fixtures.mjs'
import {
  PUBLIC_STORAGE_PREFIX,
  createStorageProxy,
  formatStorageResponse,
  rewriteUpstreamStorageUrls,
} from './storage-proxy.mjs'

const ROOT = path.resolve(import.meta.dirname, '../..')
const STATE_FILE = path.join(ROOT, '.dev-mock.json')

function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function readState() {
  try {
    const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
    return isAlive(state.pid) ? state : undefined
  } catch {
    return undefined
  }
}

if (process.argv.includes('--stop')) {
  const state = readState()
  if (state) {
    process.kill(state.pid, 'SIGTERM')
    console.log(`Stopped the mock (pid ${state.pid}, ${state.admin}).`)
  } else {
    console.log('No mock running for this checkout.')
  }
  fs.rmSync(STATE_FILE, { force: true })
  process.exit(0)
}

const running = readState()
if (running) {
  console.error(
    `A mock is already running for this checkout (pid ${running.pid}): ${running.admin}\n` +
      'Reuse it, or stop it first with `bun run dev:mock --stop`.',
  )
  process.exit(1)
}

function canListenOn(port, host) {
  return new Promise((done) => {
    const probe = net.createServer()
    probe.once('error', () => done(false))
    probe.listen(port, host, () => probe.close(() => done(true)))
  })
}

// Vite listens on every interface and the mock on loopback, so a port is free only
// when both are.
async function canListen(port) {
  return (await canListenOn(port, '127.0.0.1')) && (await canListenOn(port))
}

function freePort() {
  return new Promise((done, fail) => {
    const probe = net.createServer()
    probe.once('error', fail)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => done(port))
    })
  })
}

// A pinned port is used as is; a default port that is taken becomes a free one, so
// several worktrees can run their own mock at once.
async function pickPort(pinned, fallback, taken) {
  if (pinned) {
    return Number(pinned)
  }
  if (fallback !== taken && (await canListen(fallback))) {
    return fallback
  }
  let port = await freePort()
  while (port === taken) {
    port = await freePort()
  }
  return port
}

const PORT = await pickPort(process.env.DEV_MOCK_PORT, 8081)
const VITE_PORT = await pickPort(process.env.DEV_MOCK_VITE_PORT, 8080, PORT)
const ORIGIN = `http://127.0.0.1:${PORT}`
const DAY = 86_400_000

// A git worktree has no .env.local of its own: fall back to the main checkout's.
function envLocalPath() {
  const own = path.join(ROOT, '.env.local')
  if (fs.existsSync(own)) {
    return own
  }
  try {
    const common = execFileSync(
      'git',
      ['rev-parse', '--path-format=absolute', '--git-common-dir'],
      { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim()
    return path.join(path.dirname(common), '.env.local')
  } catch {
    return own
  }
}

function readEnvLocal() {
  try {
    const text = fs.readFileSync(envLocalPath(), 'utf8')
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
const storageProxy = createStorageProxy({ upstreamOrigin: UPSTREAM })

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
const SELLER_ID = '00000000-0000-4000-8000-000000000002'
let links = SAMPLE_LINKS.map(({ label, days, lasts, revoked, seller }) => ({
  id: crypto.randomUUID(),
  token: crypto.randomBytes(12).toString('base64url'),
  label,
  created_at: new Date(Date.now() - days * DAY).toISOString(),
  revoked_at: revoked ? new Date(Date.now() - DAY).toISOString() : null,
  expires_at: lasts === null ? null : new Date(Date.now() + (lasts - days) * DAY).toISOString(),
  seller,
  created_by: seller ? SELLER_ID : null,
}))
// Seller accounts behind Vendedores (supabase/functions/panel-users in production).
const sellers = [
  {
    id: SELLER_ID,
    username: 'vendedor',
    created_at: new Date(Date.now() - 30 * DAY).toISOString(),
    last_sign_in_at: new Date(Date.now() - DAY).toISOString(),
    disabled: false,
  },
]
const mockPassword = () => crypto.randomBytes(12).toString('base64url')

function panelUsers(body) {
  const username = String(body.username ?? '')
    .trim()
    .toLowerCase()
  const seller = sellers.find((entry) => entry.username === username)
  if (body.action === 'list') {
    return [200, [...sellers].sort((a, b) => a.username.localeCompare(b.username))]
  }
  if (!/^[a-z0-9_-]{2,40}$/.test(username)) {
    return [
      400,
      { error: 'El usuario debe tener de 2 a 40 letras minúsculas, números, "-" o "_".' },
    ]
  }
  if (body.action === 'create') {
    if (seller) {
      return [409, { error: 'Ya existe una cuenta con ese usuario.' }]
    }
    const created = {
      id: crypto.randomUUID(),
      username,
      created_at: new Date().toISOString(),
      last_sign_in_at: null,
      disabled: false,
    }
    sellers.push(created)
    return [200, { seller: created, password: mockPassword() }]
  }
  if (!seller) {
    return [404, { error: 'No existe un vendedor con ese usuario.' }]
  }
  if (body.action === 'reset') {
    return [200, { password: mockPassword() }]
  }
  if (body.action === 'disable' || body.action === 'enable') {
    seller.disabled = body.action === 'disable'
    return [200, { ok: true }]
  }
  return [400, { error: 'Acción desconocida.' }]
}

// Who is signed in: set by the login request, read by every link and metrics call.
let user = { role: 'admin', username: 'demo' }
const isActive = (link) =>
  !link.invalidated &&
  !link.revoked_at &&
  (!link.expires_at || new Date(link.expires_at) > new Date())
const visibleLinks = () =>
  user.role === 'admin' ? links : links.filter((link) => link.seller === user.username)
const linkRow = ({ created_by, ...row }) => row
const uploads = new Map()
const events = []

// Field web-vitals: a few seeded daily-rollup samples so the admin card has a p75 table
// locally, plus whatever the page records. Localhost visits are not counted by the app.
const VITAL_BOUNDARIES = {
  cls: [0.01, 0.025, 0.05, 0.075, 0.1, 0.15, 0.2, 0.25, 0.5, 1, 2, 5],
  default: [
    100, 200, 300, 400, 500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 8000, 10_000, 30_000,
    60_000,
  ],
}
const vitals = []

function seedVitals() {
  const values = {
    '/producto/$model': {
      lcp: [1200, 1800, 2400, 3200],
      inp: [120, 180, 240, 320],
      cls: [0.02, 0.05, 0.08, 0.12],
      ttfb: [400, 500, 600, 700],
      nav: [120, 150, 180, 220],
    },
    '/productos': {
      lcp: [900, 1400, 2000, 2600],
      inp: [100, 150, 200, 250],
      cls: [0.01, 0.03, 0.06, 0.09],
      ttfb: [300, 400, 500, 600],
      nav: [100, 130, 160, 190],
    },
    '/lista/$token': {
      lcp: [1500, 2200, 2800, 3600],
      inp: [140, 200, 260, 340],
      cls: [0.03, 0.06, 0.1, 0.14],
      ttfb: [450, 550, 650, 750],
      nav: [130, 170, 210, 240],
    },
  }
  const attribution = { lcp: 'img#hero', inp: 'button.cta', cls: 'div.grid', ttfb: '', nav: '' }
  for (const [route, metrics] of Object.entries(values)) {
    for (const [metric, samples] of Object.entries(metrics)) {
      for (const value of samples) {
        vitals.push({
          p_metric: metric,
          p_value: value,
          p_route: route,
          p_release: 'dev',
          p_renderer: 'react-dom',
          p_attribution: attribution[metric],
        })
      }
    }
  }
  for (const value of [1100, 1600, 2100, 2700]) {
    vitals.push({
      p_metric: 'lcp',
      p_value: value,
      p_route: '/producto/$model',
      p_release: 'a19b531',
      p_renderer: 'react-dom',
      p_attribution: 'img#hero',
    })
  }
}
seedVitals()

function vitalUpper(metric, value) {
  const bounds = metric === 'cls' ? VITAL_BOUNDARIES.cls : VITAL_BOUNDARIES.default
  return bounds.find((bound) => value <= bound) ?? bounds.at(-1)
}

function webVitals(days = 30) {
  const period = Math.max(1, Math.min(Number(days) || 30, 90))
  const groups = new Map()
  for (const sample of vitals) {
    const key = [sample.p_route, sample.p_release, sample.p_renderer, sample.p_metric].join(
      '\u0000',
    )
    const group = groups.get(key) ?? {
      route: sample.p_route,
      release: sample.p_release,
      renderer: sample.p_renderer,
      metric: sample.p_metric,
      values: [],
    }
    group.values.push(sample.p_value)
    groups.set(key, group)
  }
  const rows = [...groups.values()].map((group) => {
    const values = [...group.values].sort((a, b) => a - b)
    const p75 = values[Math.max(0, Math.ceil(values.length * 0.75) - 1)]
    return {
      route: group.route,
      release: group.release,
      renderer: group.renderer,
      metric: group.metric,
      samples: values.length,
      p75: vitalUpper(group.metric, p75),
    }
  })
  const labels = new Map()
  for (const sample of vitals) {
    if (!sample.p_attribution) {
      continue
    }
    const key = [sample.p_metric, sample.p_attribution].join('\u0000')
    const row = labels.get(key) ?? {
      metric: sample.p_metric,
      attribution: sample.p_attribution,
      samples: 0,
    }
    row.samples += 1
    labels.set(key, row)
  }
  return {
    since: new Date(Date.now() - (period - 1) * DAY).toLocaleDateString('en-CA'),
    rows: rows.sort(
      (a, b) =>
        a.route.localeCompare(b.route) ||
        a.release.localeCompare(b.release) ||
        a.metric.localeCompare(b.metric),
    ),
    attribution: [...labels.values()].sort((a, b) => b.samples - a.samples),
  }
}

const toRow = ({ sort, ...row }) => row
const sorted = () => [...items].sort((a, b) => a.sort - b.sort || a.id - b.id)
const idFilter = (url) => (url.searchParams.get('id') ?? '').replace(/^eq\./, '')

const countEvents = (kind) => events.filter((event) => event.p_kind === kind).length
const encodeBase64Url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

// Metrics: fixed sample numbers plus whatever was tracked since the mock started.
// Tracking began 12 days ago, so "7 días" is complete and 30/90 show the days before it greyed out.
const TRACKED_DAYS = 12
function metrics(days = 30) {
  const length = Math.min(Math.max(Number(days) || 30, 1), 90, TRACKED_DAYS)
  const daily = Array.from({ length }, (_, back) => {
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
    tracking_since: new Date(Date.now() - (TRACKED_DAYS - 1) * DAY).toLocaleDateString('en-CA'),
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
    links: linkMetrics(),
  }
}

// Sample numbers per link; a seller only gets their own links.
function linkMetrics() {
  const visible = new Set(visibleLinks().map((link) => link.id))
  return links
    .map((link, index) => ({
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
    }))
    .filter((row) => visible.has(row.link_id))
}

// Auth: a fake admin or seller session. supabase-js only stores and replays it.
function session() {
  const authUser = {
    id: user.role === 'seller' ? SELLER_ID : '00000000-0000-4000-8000-000000000001',
    aud: 'authenticated',
    role: 'authenticated',
    email: `${user.username}@panel.sanyilights.invalid`,
    app_metadata: { role: user.role, username: user.username },
    user_metadata: {},
    created_at: new Date().toISOString(),
  }
  const expiresAt = Math.floor(Date.now() / 1000) + 24 * 3600
  const accessToken = [
    encodeBase64Url({ alg: 'HS256', typ: 'JWT' }),
    encodeBase64Url({
      sub: authUser.id,
      role: 'authenticated',
      app_metadata: authUser.app_metadata,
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
    user: authUser,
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
    const { email } = await readJson(req)
    if (email) {
      const username = String(email).split('@')[0]
      const seller = sellers.find((entry) => entry.username === username)
      if (seller?.disabled) {
        return send(res, 400, { error: 'invalid_grant', error_description: 'User is banned' })
      }
      user = {
        role: seller || username.startsWith('vendedor') ? 'seller' : 'admin',
        username,
      }
    }
    return send(res, 200, session())
  }
  if (path === '/auth/v1/user') {
    return send(res, 200, session().user)
  }
  if (path === '/auth/v1/logout') {
    return send(res, 204)
  }

  if (path === '/functions/v1/panel-users' && method === 'POST') {
    if (user.role !== 'admin') {
      return send(res, 403, { error: 'Admin session required' })
    }
    const [status, body] = panelUsers(await readJson(req))
    return send(res, status, body)
  }
  if (path === '/rest/v1/rpc/get_price_list' && method === 'POST') {
    const body = await readJson(req)
    const link = links.find((entry) => entry.token === body.p_token && isActive(entry))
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
    // Like the real function: a new list takes every active link down.
    const now = new Date().toISOString()
    for (const link of links) {
      if (isActive(link)) {
        link.revoked_at = now
      }
      link.invalidated = true
    }
    return send(res, 200, items.length)
  }
  if (path === '/rest/v1/rpc/track_site_event' && method === 'POST') {
    events.push(await readJson(req))
    return send(res, 200, null)
  }
  if (path === '/rest/v1/rpc/record_web_vital' && method === 'POST') {
    const sample = await readJson(req)
    // Like the SQL function: signed-in panel accounts are not site visitors.
    if (user.role !== 'admin' && user.role !== 'seller') {
      vitals.push(sample)
    }
    return send(res, 200, null)
  }
  if (path === '/rest/v1/rpc/web_vitals_metrics' && method === 'POST') {
    if (user.role !== 'admin') {
      return send(res, 403, { code: '42501', message: 'Admin session required' })
    }
    return send(res, 200, webVitals((await readJson(req)).p_days))
  }
  if (path === '/rest/v1/rpc/site_metrics' && method === 'POST') {
    if (user.role !== 'admin') {
      return send(res, 403, { code: '42501', message: 'Admin session required' })
    }
    return send(res, 200, metrics((await readJson(req)).p_days))
  }
  if (path === '/rest/v1/rpc/price_list_link_metrics' && method === 'POST') {
    return send(res, 200, linkMetrics())
  }
  if (path === '/rest/v1/rpc/create_price_list_link' && method === 'POST') {
    const body = await readJson(req)
    const days = user.role === 'seller' ? (body.p_days ?? 7) : body.p_days
    const link = {
      id: crypto.randomUUID(),
      token: crypto.randomBytes(12).toString('base64url'),
      label: String(body.p_label ?? '').trim(),
      created_at: new Date().toISOString(),
      revoked_at: null,
      expires_at: days === null ? null : new Date(Date.now() + days * DAY).toISOString(),
      seller: user.role === 'seller' ? user.username : null,
      created_by: user.role === 'seller' ? SELLER_ID : null,
    }
    links.unshift(link)
    return send(res, 200, linkRow(link))
  }
  if (path === '/rest/v1/rpc/set_price_list_link_revoked' && method === 'POST') {
    const { p_id, p_revoked } = await readJson(req)
    if (!visibleLinks().some((link) => link.id === p_id && !link.invalidated)) {
      return send(res, 404, { code: 'P0002', message: 'Link not found' })
    }
    links = links.map((link) =>
      link.id === p_id
        ? { ...link, revoked_at: p_revoked ? new Date().toISOString() : null }
        : link,
    )
    return send(res, 200, null)
  }

  if (path === '/rest/v1/price_list_items') {
    if (method === 'GET') {
      // Publishing asks for an exact count before it retires old photos (loadItemImages).
      if (/count=exact/.test(String(req.headers.prefer ?? ''))) {
        res.setHeader('Content-Range', `0-${Math.max(items.length - 1, 0)}/${items.length}`)
      }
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
        [...visibleLinks()].sort((a, b) => b.created_at.localeCompare(a.created_at)).map(linkRow),
      )
    }
    if (method === 'DELETE' && user.role === 'admin') {
      links = links.filter((link) => link.id !== idFilter(url))
      return send(res, 204)
    }
    return send(res, 403, { code: '42501', message: 'Admin session required' })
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
  if (path.startsWith(PUBLIC_STORAGE_PREFIX) && (method === 'GET' || method === 'HEAD')) {
    const entry = await storageProxy.load(path.slice(PUBLIC_STORAGE_PREFIX.length))
    const formatted = formatStorageResponse(entry, {
      method,
      rangeHeader: req.headers.range,
    })
    res.writeHead(formatted.status, formatted.headers)
    return res.end(formatted.body)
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
  const raw = Buffer.from(await upstream.arrayBuffer())
  const contentType = responseHeaders['content-type'] ?? ''
  const payload =
    req.method !== 'HEAD' && contentType.includes('json')
      ? Buffer.from(rewriteUpstreamStorageUrls(raw.toString('utf8'), UPSTREAM, ORIGIN), 'utf8')
      : raw
  res.writeHead(upstream.status, responseHeaders)
  res.end(payload)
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
    `Supabase mock on ${ORIGIN} · ${items.length} sample items · reads ${UPSTREAM || '(no upstream)'} · storage ${storageProxy.mode}`,
  )
  console.log(`Admin: http://localhost:${VITE_PORT}/admin (any username and password)`)
  console.log(
    `Seller: http://localhost:${VITE_PORT}/vendedores (a username that starts with "vendedor")`,
  )
  const priceList = `http://localhost:${VITE_PORT}/lista/${links.find(isActive).token}`
  console.log(`Price list: ${priceList}`)
  fs.writeFileSync(
    STATE_FILE,
    `${JSON.stringify(
      {
        pid: process.pid,
        mock: ORIGIN,
        vite: `http://localhost:${VITE_PORT}`,
        admin: `http://localhost:${VITE_PORT}/admin`,
        seller: `http://localhost:${VITE_PORT}/vendedores`,
        priceList,
      },
      null,
      2,
    )}\n`,
  )
  process.on('exit', () => {
    try {
      if (JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')).pid === process.pid) {
        fs.rmSync(STATE_FILE)
      }
    } catch {
      // Already gone or replaced by another run: nothing to clean up.
    }
  })
  if (!process.argv.includes('--vite')) {
    process.on('SIGINT', () => process.exit(0))
    process.on('SIGTERM', () => process.exit(0))
  } else {
    // Exported shell variables beat .env files in Vite: pin the app to the mock.
    const env = {
      ...process.env,
      VITE_PUBLIC_SUPABASE_URL: ORIGIN,
      VITE_PUBLIC_SUPABASE_ANON_KEY: 'mock-anon-key',
    }
    // Its own process group, so stopping the mock also stops Vite and nothing is left
    // holding the port.
    const vite = spawn(
      'npx',
      ['vite', '--mode', 'mock', '--port', String(VITE_PORT), '--strictPort'],
      { stdio: 'inherit', env, detached: true },
    )
    const stop = (code) => {
      try {
        if (vite.pid) {
          process.kill(-vite.pid, 'SIGTERM')
        }
      } catch {
        // Vite already exited.
      }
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
