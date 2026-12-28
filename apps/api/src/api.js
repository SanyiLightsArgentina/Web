// Worker HTTP API (#103): every Backend contract from apps/web/src/lib/backend.ts
// over D1, plus anonymous tracking and the public /lista/:token read.
// Who may do what:
// - catalog, site settings, and price-list reads are public;
// - catalog writes, site sections, price-list items/imports, metrics, and
//   seller accounts are admin-only;
// - links are panel-only (sellers see and revoke only their own, create
//   with a 30/day limit and no never-expiring links; delete is admin-only);
// - tracking drops bots, panel activity without a client link, and
//   price-list activity without a valid link.
// apps/web/src/lib/cloudflare-backend.ts is its only client.
import { and, asc, count, desc, eq, getTableColumns, gte, notExists, sql } from 'drizzle-orm'
import { PANEL_USERNAME, USERNAME_RULE_MESSAGE, normalizePanelUsername } from '@sanyi/core/auth'
import {
  CHANNELS,
  ROUTE_TEMPLATE,
  SITE_EVENT_SOURCES,
  SITE_PAGES,
  TRACKED_EVENT_KINDS,
  WEB_VITAL_METRICS,
  WEB_VITAL_RENDERERS,
  isAutomatedUserAgent,
  normalizeSearch,
} from '@sanyi/core/metrics'
import { PRICE_LIST_LIMITS, readPriceListDraft } from '@sanyi/core/price-list'
import { siteSectionProblem } from '@sanyi/core/site-settings'
import { drizzle } from 'drizzle-orm/d1'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import {
  bearerToken,
  generatePassword,
  hashPassword,
  panelUserFromRequest,
  signSession,
  toPanelUser,
  verifyPassword,
  verifySession,
} from './auth.js'
import { bucketIndex, buenosAiresDay, clampDays, summarizeWebVitals } from './metrics.js'
import { linkMetricsJson, siteMetricsJson, webVitalsJson } from './metrics-sql.js'
import {
  categories,
  priceListItems,
  priceListLinks,
  priceListSettings,
  products,
  siteEvents,
  siteSettings,
  users,
} from './schema.js'

const storefrontOrigin =
  /^https?:\/\/(?:sanyilights\.com\.ar|sanyilights(?:-[a-z0-9]+)*-husseymarcos\.vercel\.app|localhost:\d+)$/
const DAY_MS = 86_400_000
const nowIso = () => new Date().toISOString()
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)
const asString = (value) => (typeof value === 'string' ? value : '')
const codePoints = (value) => [...value].length

export const api = new Hono()
api.use(
  '*',
  cors({
    origin: (origin) => (storefrontOrigin.test(origin) ? origin : undefined),
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    // Every tracking call preflights; caching it halves the requests that count
    // toward the Workers Free daily limit.
    maxAge: 86_400,
  }),
)

// Visitors reuse the catalog between page loads: fresh for a minute, then shown
// while the browser refetches it. The same responses also live in the edge
// cache, so most visits never reach D1. The panel bypasses both (it sends
// Authorization, and cloudflare-backend.ts asks for a reload when it must see
// its own edits); errors and writes are never stored.
api.use('/catalog/*', async (c, next) => {
  const request = c.req.raw
  const cache = edgeCache()
  const bypass =
    request.method !== 'GET' ||
    request.headers.has('Authorization') ||
    /(?:no-cache|no-store|reload|max-age=0)/i.test(request.headers.get('Cache-Control') ?? '')
  if (!bypass && cache) {
    const hit = await cache.match(request).catch(() => undefined)
    if (hit) {
      return hit
    }
  }
  await next()
  if (c.req.method === 'GET' && c.res.status === 200) {
    c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=86400')
    if (!bypass && cache) {
      waitFor(
        c,
        cache.put(request, c.res.clone()).catch(() => {}),
      )
    }
  }
})

function edgeCache() {
  try {
    return typeof caches !== 'undefined' ? caches.default : undefined
  } catch {
    return undefined
  }
}

function waitFor(c, work) {
  try {
    c.executionCtx.waitUntil(work)
  } catch {
    // No execution context (tests calling api.fetch directly): let the work run.
  }
}

/**
 * Drop cached anonymous reads after a Catalog or site-section write, so the
 * next visitor sees the change instead of waiting out the 60 s TTL. Awaited
 * before the write answers, but best-effort: a failed purge never fails it.
 */
async function purgeCatalog(c, paths) {
  const cache = edgeCache()
  if (!cache) {
    return
  }
  try {
    const { origin } = new URL(c.req.url)
    await Promise.all(
      [...new Set(paths)].map((path) => cache.delete(`${origin}${path}`).catch(() => {})),
    )
  } catch {
    // Cache unavailable: reads simply live out their TTL.
  }
}

const productReads = (model) => [
  '/catalog/products',
  ...(model ? [`/catalog/products/${encodeURIComponent(model)}`] : []),
]

const dbOf = (c) => drizzle(c.env.DB)
const fail = (c, status, error) => c.json({ error }, status)

async function panelUser(c) {
  return panelUserFromRequest(c.req.raw, c.env, dbOf(c))
}

async function adminUser(c) {
  const user = await panelUser(c)
  return user?.role === 'admin' ? user : null
}

async function bodyJson(c) {
  const body = await c.req.json().catch(() => null)
  return isRecord(body) ? body : {}
}

const productRow = (row, detail = false) => {
  const mapped = {
    id: row.id,
    model: row.model,
    description: row.description,
    category_id: row.categoryId,
    images: row.images ?? [],
    contents: row.contents ?? [],
    videos: row.videos ?? [],
    new: row.isNew,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  }
  if (detail) {
    mapped.technical_description = row.technicalDescription
  }
  return mapped
}

const categoryRow = (row) => ({ id: row.id, name: row.name, created_at: row.createdAt })

const itemRow = (row) => ({
  id: row.id,
  sector: row.sector,
  family: row.family,
  name: row.name,
  model: row.model,
  price: row.price,
  price_per: row.pricePer,
  pack_type: row.packType,
  pack_qty: row.packQty,
  pack_area: row.packArea,
  is_new: row.isNew,
  image: row.image,
})

// D1 builds the list as JSON: mapping hundreds of rows here took up to 17 ms of
// CPU on a client's visit, over the 10 ms Workers Free allows.
const PRICE_ITEMS_JSON = `(
  select json_group_array(json_object(
    'id', id, 'sector', sector, 'family', family, 'name', name, 'model', model, 'price', price,
    'price_per', price_per, 'pack_type', pack_type, 'pack_qty', pack_qty, 'pack_area', pack_area,
    'is_new', json(iif(is_new, 'true', 'false')), 'image', image
  ) order by sort, id) from price_list_items
)`

// The public product list is built in D1 too, without technical_description:
// selecting every column parsed and re-serialized rows the list never shows.
const PRODUCTS_JSON = `(
  select coalesce(json_group_array(json_object(
    'id', id, 'model', model, 'description', description, 'category_id', category_id,
    'images', json(images), 'contents', json(contents), 'videos', json(videos),
    'new', json(iif(new, 'true', 'false')), 'created_at', created_at, 'updated_at', updated_at
  ) order by created_at desc, id desc), '[]') from products
)`

const jsonText = (c, text) => c.body(text, 200, { 'Content-Type': 'application/json' })

const linkRow = (row) => ({
  id: row.id,
  token: row.token,
  label: row.label,
  created_at: row.createdAt,
  revoked_at: row.revokedAt,
  expires_at: row.expiresAt,
  invalidated: row.invalidated,
  seller: row.seller,
})

const sellerRow = (row) => ({
  id: row.id,
  username: row.username,
  created_at: row.createdAt,
  last_sign_in_at: row.lastSignInAt,
  disabled: row.disabled,
})

const isLinkToken = (token) => typeof token === 'string' && token !== '' && token.length <= 64

const isActiveLink = (row) =>
  Boolean(row) &&
  !row.revokedAt &&
  !row.invalidated &&
  !(row.expiresAt && Date.parse(row.expiresAt) <= Date.now())

const HOURLY_EVENT_LIMIT = 5000

const hourlyEvents = (db) =>
  db
    .select({ n: count() })
    .from(siteEvents)
    .where(gte(siteEvents.createdAt, new Date(Date.now() - 3_600_000).toISOString()))

// Auth ---------------------------------------------------------------------

api.post('/auth/login', async (c) => {
  if (!c.env.SESSION_SECRET) {
    return fail(c, 503, 'Auth not configured')
  }
  const body = await bodyJson(c)
  const username = normalizePanelUsername(asString(body.username))
  const password = asString(body.password)
  if (!PANEL_USERNAME.test(username)) {
    return fail(c, 401, 'Credenciales incorrectas')
  }
  const db = dbOf(c)
  const [row] = await db.select().from(users).where(eq(users.username, username)).limit(1)
  if (!row || row.disabled || !(await verifyPassword(password, row.passwordHash))) {
    return fail(c, 401, 'Credenciales incorrectas')
  }
  await db.update(users).set({ lastSignInAt: nowIso() }).where(eq(users.id, row.id))
  return c.json({
    user: toPanelUser(row),
    token: await signSession(row.id, c.env.SESSION_SECRET),
  })
})

api.get('/auth/session', async (c) => c.json({ user: await panelUser(c) }))

// Catalog ------------------------------------------------------------------

api.get('/catalog/products', async (c) => {
  return jsonText(c, await c.env.DB.prepare(`select ${PRODUCTS_JSON} as list`).first('list'))
})

api.get('/catalog/products/:model', async (c) => {
  const db = dbOf(c)
  const [row] = await db
    .select()
    .from(products)
    .where(eq(products.model, c.req.param('model')))
    .limit(1)
  if (!row) {
    return fail(c, 404, 'No se pudo cargar el producto')
  }
  return c.json({ technical_description: row.technicalDescription })
})

api.get('/catalog/categories', async (c) => {
  const db = dbOf(c)
  const rows = await db.select().from(categories).orderBy(asc(categories.name))
  return c.json(rows.map(categoryRow))
})

api.get('/catalog/site-settings', async (c) => {
  const db = dbOf(c)
  const rows = await db.select().from(siteSettings)
  return c.json(rows.map((row) => ({ key: row.key, value: row.value })))
})

function productFields(body, { partial = false } = {}) {
  const fields = {}
  const has = (key) => key in body
  if (!partial || has('model')) {
    const model = asString(body.model).trim()
    if (!model || codePoints(model) > 255) {
      return { error: 'Invalid model' }
    }
    fields.model = model
  }
  if (!partial || has('description')) {
    if (typeof body.description !== 'string') {
      return { error: 'Invalid description' }
    }
    fields.description = body.description
  }
  if (has('technical_description')) {
    fields.technicalDescription =
      typeof body.technical_description === 'string' ? body.technical_description : null
  }
  if (has('category_id')) {
    fields.categoryId =
      body.category_id === null || body.category_id === undefined ? null : Number(body.category_id)
    if (fields.categoryId !== null && !Number.isInteger(fields.categoryId)) {
      return { error: 'Invalid category' }
    }
  }
  for (const [input, output] of [
    ['images', 'images'],
    ['contents', 'contents'],
    ['videos', 'videos'],
  ]) {
    if (has(input)) {
      if (!Array.isArray(body[input]) || body[input].some((entry) => typeof entry !== 'string')) {
        return { error: `Invalid ${input}` }
      }
      fields[output] = body[input]
    }
  }
  if (has('new')) {
    fields.isNew = body.new === true
  }
  return { fields }
}

api.post('/catalog/products', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const { fields, error } = productFields(await bodyJson(c))
  if (error) {
    return fail(c, 400, error)
  }
  const db = dbOf(c)
  const ts = nowIso()
  try {
    const [row] = await db
      .insert(products)
      .values({ ...fields, createdAt: ts, updatedAt: ts })
      .returning()
    await purgeCatalog(c, productReads(row.model))
    return c.json(productRow(row, true), 201)
  } catch {
    return fail(c, 409, 'Ya existe un producto con ese modelo.')
  }
})

api.patch('/catalog/products/:id', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const id = Number(c.req.param('id'))
  if (!Number.isInteger(id)) {
    return fail(c, 404, 'Product not found')
  }
  const { fields, error } = productFields(await bodyJson(c), { partial: true })
  if (error) {
    return fail(c, 400, error)
  }
  const db = dbOf(c)
  try {
    const [existing] = await db
      .select({ model: products.model })
      .from(products)
      .where(eq(products.id, id))
      .limit(1)
    if (!existing) {
      return fail(c, 404, 'Product not found')
    }
    const [row] = await db
      .update(products)
      .set({ ...fields, updatedAt: nowIso() })
      .where(eq(products.id, id))
      .returning()
    if (!row) {
      return fail(c, 404, 'Product not found')
    }
    await purgeCatalog(c, [...productReads(existing.model), ...productReads(row.model)])
    return c.json(productRow(row, true))
  } catch {
    return fail(c, 409, 'Ya existe un producto con ese modelo.')
  }
})

api.delete('/catalog/products/:id', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const id = Number(c.req.param('id'))
  const db = dbOf(c)
  const [row] = await db
    .delete(products)
    .where(eq(products.id, id))
    .returning({ id: products.id, model: products.model })
  if (!row) {
    return fail(c, 404, 'Product not found')
  }
  await purgeCatalog(c, productReads(row.model))
  return c.body(null, 204)
})

api.post('/catalog/categories', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const name = asString((await bodyJson(c)).name).trim()
  if (!name || codePoints(name) > 100) {
    return fail(c, 400, 'Invalid category name')
  }
  const db = dbOf(c)
  try {
    const [row] = await db.insert(categories).values({ name, createdAt: nowIso() }).returning()
    await purgeCatalog(c, ['/catalog/categories'])
    return c.json(categoryRow(row), 201)
  } catch {
    return fail(c, 409, 'Ya existe una categoría con ese nombre.')
  }
})

api.patch('/catalog/categories/:id', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const id = Number(c.req.param('id'))
  const name = asString((await bodyJson(c)).name).trim()
  if (!Number.isInteger(id) || !name || codePoints(name) > 100) {
    return fail(c, 400, 'Invalid category name')
  }
  const db = dbOf(c)
  try {
    const [row] = await db.update(categories).set({ name }).where(eq(categories.id, id)).returning()
    if (!row) {
      return fail(c, 404, 'Category not found')
    }
    await purgeCatalog(c, ['/catalog/categories'])
    return c.json(categoryRow(row))
  } catch {
    return fail(c, 409, 'Ya existe una categoría con ese nombre.')
  }
})

api.delete('/catalog/categories/:id', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const id = Number(c.req.param('id'))
  const db = dbOf(c)
  // Postgres enforced this with a foreign key: a category in use stays.
  const [row] = await db
    .delete(categories)
    .where(
      and(
        eq(categories.id, id),
        notExists(db.select({ id: products.id }).from(products).where(eq(products.categoryId, id))),
      ),
    )
    .returning({ id: categories.id })
  if (!row) {
    return fail(c, 409, 'La categoría no existe o tiene productos.')
  }
  await purgeCatalog(c, ['/catalog/categories'])
  return c.body(null, 204)
})

// Site sections ------------------------------------------------------------

api.put('/site-sections/:key', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const key = c.req.param('key')
  const body = await bodyJson(c)
  const value = 'value' in body ? body.value : null
  const problem = siteSectionProblem(key, value)
  if (problem) {
    return fail(c, 400, problem)
  }
  const db = dbOf(c)
  const ts = nowIso()
  await db
    .insert(siteSettings)
    .values({ key, value, updatedAt: ts })
    .onConflictDoUpdate({ target: siteSettings.key, set: { value, updatedAt: ts } })
  await purgeCatalog(c, ['/catalog/site-settings'])
  return c.json({ key, value })
})

// Price list ----------------------------------------------------------------

const itemValues = (draft, extra = {}) => ({
  sector: draft.sector,
  family: draft.family,
  name: draft.name,
  model: draft.model,
  price: draft.price,
  pricePer: draft.price_per,
  packType: draft.pack_type,
  packQty: draft.pack_qty,
  packArea: draft.pack_area,
  isNew: draft.is_new,
  image: draft.image,
  ...extra,
})

api.get('/price-list/items', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  return jsonText(c, await c.env.DB.prepare(`select ${PRICE_ITEMS_JSON} as list`).first('list'))
})

api.get('/price-list/settings', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const db = dbOf(c)
  const [row] = await db
    .select()
    .from(priceListSettings)
    .where(eq(priceListSettings.id, 1))
    .limit(1)
  return c.json({
    updated_on: row?.updatedOn ?? new Date().toISOString().slice(0, 10),
    sectors: row?.sectors ?? [],
  })
})

api.post('/price-list/items', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const body = await bodyJson(c)
  const { draft, error } = readPriceListDraft(body)
  if (error) {
    return fail(c, 400, error)
  }
  const sort = Number.isInteger(body.sort) ? body.sort : 0
  const db = dbOf(c)
  const [row] = await db
    .insert(priceListItems)
    .values(itemValues(draft, { sort, updatedAt: nowIso() }))
    .returning()
  return c.json(itemRow(row), 201)
})

api.patch('/price-list/items/:id', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const id = Number(c.req.param('id'))
  const { draft, error } = readPriceListDraft(await bodyJson(c))
  if (error) {
    return fail(c, 400, error)
  }
  const db = dbOf(c)
  const [row] = await db
    .update(priceListItems)
    .set(itemValues(draft, { updatedAt: nowIso() }))
    .where(eq(priceListItems.id, id))
    .returning()
  if (!row) {
    return fail(c, 404, 'Item not found')
  }
  return c.json(itemRow(row))
})

api.delete('/price-list/items/:id', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const id = Number(c.req.param('id'))
  const db = dbOf(c)
  const [row] = await db
    .delete(priceListItems)
    .where(eq(priceListItems.id, id))
    .returning({ id: priceListItems.id })
  if (!row) {
    return fail(c, 404, 'Item not found')
  }
  return c.body(null, 204)
})

api.put('/price-list', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const body = await bodyJson(c)
  if (!Array.isArray(body.items) || body.items.length > PRICE_LIST_LIMITS.maxItems) {
    return fail(c, 400, 'Invalid price list')
  }
  const drafts = []
  for (const [index, item] of body.items.entries()) {
    const { draft, error } = readPriceListDraft(item)
    if (error) {
      return fail(c, 400, error)
    }
    drafts.push({ ...draft, sort: index + 1 })
  }
  const updatedOn =
    typeof body.updated_on === 'string' && body.updated_on
      ? body.updated_on
      : new Date().toISOString().slice(0, 10)
  const sectors = Array.isArray(body.sectors)
    ? body.sectors.filter((s) => typeof s === 'string')
    : undefined
  const db = dbOf(c)
  const ts = nowIso()
  // One batch is one transaction, so a failure leaves the current list intact.
  // json_each keeps it at four statements whatever the list size.
  await db.batch([
    db.delete(priceListItems),
    // Columns follow the order of priceListItems in schema.js; a null id autoincrements.
    db.insert(priceListItems).select(sql`
      select null, value->>'sort', value->>'sector', value->>'family', value->>'name',
        value->>'model', value->>'price', value->>'is_new', value->>'image', ${ts},
        value->>'price_per', value->>'pack_type', value->>'pack_qty', value->>'pack_area'
      from json_each(${JSON.stringify(drafts)})`),
    db
      .insert(priceListSettings)
      .values({ id: 1, updatedOn, sectors: sectors ?? [] })
      .onConflictDoUpdate({
        target: priceListSettings.id,
        set: sectors === undefined ? { updatedOn } : { updatedOn, sectors },
      }),
    // Publishing a new list invalidates every outstanding link (replace_price_list):
    // unexpired links also get revoked_at stamped; expired ones keep theirs.
    db
      .update(priceListLinks)
      .set({
        invalidated: true,
        revokedAt: sql`case when expires_at is null or expires_at > ${ts}
          then coalesce(revoked_at, ${ts}) else revoked_at end`,
      })
      .where(eq(priceListLinks.invalidated, false)),
  ])
  return c.json({ count: drafts.length })
})

api.get('/price-list/links', async (c) => {
  const user = await panelUser(c)
  if (!user) {
    return fail(c, 401, 'Panel session required')
  }
  const db = dbOf(c)
  const rows =
    user.role === 'admin'
      ? await db.select().from(priceListLinks).orderBy(desc(priceListLinks.createdAt))
      : await db
          .select()
          .from(priceListLinks)
          .where(eq(priceListLinks.createdBy, user.id))
          .orderBy(desc(priceListLinks.createdAt))
  return c.json(rows.map(linkRow))
})

api.post('/price-list/links', async (c) => {
  const user = await panelUser(c)
  if (!user) {
    return fail(c, 401, 'Panel session required')
  }
  const body = await bodyJson(c)
  const label = asString(body.label).trim()
  if (codePoints(label) < 1 || codePoints(label) > PRICE_LIST_LIMITS.linkLabel) {
    return fail(c, 400, 'Invalid label')
  }
  const days = body.days === undefined ? null : body.days
  if (days === null) {
    if (user.role !== 'admin') {
      return fail(c, 400, 'Invalid duration')
    }
  } else if (!Number.isInteger(days) || days < 1 || days > PRICE_LIST_LIMITS.linkDays) {
    return fail(c, 400, 'Invalid duration')
  }
  const db = dbOf(c)
  const ts = nowIso()
  if (user.role === 'seller') {
    const since = new Date(Date.now() - DAY_MS).toISOString()
    const today = await db
      .select({ id: priceListLinks.id })
      .from(priceListLinks)
      .where(and(eq(priceListLinks.createdBy, user.id), gte(priceListLinks.createdAt, since)))
    if (today.length >= PRICE_LIST_LIMITS.linksPerSellerPerDay) {
      return fail(
        c,
        429,
        'Llegaste al límite de links por hoy. Probá mañana o pedíselo a un administrador.',
      )
    }
  }
  const token = base64UrlToken()
  const row = {
    id: crypto.randomUUID(),
    token,
    label,
    createdAt: ts,
    revokedAt: null,
    expiresAt: days === null ? null : new Date(Date.now() + days * DAY_MS).toISOString(),
    invalidated: false,
    createdBy: user.role === 'seller' ? user.id : null,
    seller: user.role === 'seller' ? user.username : null,
  }
  await db.insert(priceListLinks).values(row)
  return c.json(linkRow(row), 201)
})

function base64UrlToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

api.patch('/price-list/links/:id/revoked', async (c) => {
  const user = await panelUser(c)
  if (!user) {
    return fail(c, 401, 'Panel session required')
  }
  const body = await bodyJson(c)
  const revoked = body.revoked === true
  const db = dbOf(c)
  const [existing] = await db
    .select()
    .from(priceListLinks)
    .where(eq(priceListLinks.id, c.req.param('id')))
    .limit(1)
  if (
    !existing ||
    existing.invalidated ||
    (user.role !== 'admin' && existing.createdBy !== user.id)
  ) {
    return fail(c, 404, 'Link not found')
  }
  const revokedAt = revoked ? (existing.revokedAt ?? nowIso()) : null
  await db.update(priceListLinks).set({ revokedAt }).where(eq(priceListLinks.id, existing.id))
  return c.json(linkRow({ ...existing, revokedAt }))
})

api.delete('/price-list/links/:id', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const db = dbOf(c)
  const id = c.req.param('id')
  // The recorded activity outlives the link, as `on delete set null` did.
  const [, [row]] = await db.batch([
    db.update(siteEvents).set({ linkId: null }).where(eq(siteEvents.linkId, id)),
    db.delete(priceListLinks).where(eq(priceListLinks.id, id)).returning({ id: priceListLinks.id }),
  ])
  if (!row) {
    return fail(c, 404, 'Link not found')
  }
  return c.body(null, 204)
})

api.get('/price-list/:token', async (c) => {
  const db = dbOf(c)
  const token = c.req.param('token')
  const missing = () => fail(c, 404, 'No se pudo cargar la lista de precios')
  if (!isLinkToken(token)) {
    return missing()
  }
  // '' is a visitor whose browser has no storage: counted, without an id.
  const session = c.req.query('session')
  const counted = session !== undefined && !isAutomatedUserAgent(c.req.header('User-Agent'))
  // Each trip to D1 costs the client about 110 ms, so one batch reads everything.
  // The list hangs off the link's row: an unknown token never reads the items.
  const [[link], [events] = []] = await db.batch([
    db
      .select({
        ...getTableColumns(priceListLinks),
        list: sql`json_object(
          'updated_on', (select updated_on from price_list_settings where id = 1),
          'sectors', json(coalesce((select sectors from price_list_settings where id = 1), '[]')),
          'items', ${sql.raw(PRICE_ITEMS_JSON)}
        )`,
      })
      .from(priceListLinks)
      .where(eq(priceListLinks.token, token))
      .limit(1),
    ...(counted ? [hourlyEvents(db)] : []),
  ])
  if (!isActiveLink(link)) {
    return missing()
  }
  if (counted && events.n < HOURLY_EVENT_LIMIT) {
    const createdAt = nowIso()
    const record = async () => {
      const user = await panelUser(c)
      await db.insert(siteEvents).values({
        createdAt,
        kind: 'price_list_view',
        source: 'price_list',
        linkId: link.id,
        sessionId: session.slice(0, 64) || null,
        fromPanel: user !== null,
      })
    }
    // The client does not wait for the visit to be recorded.
    c.executionCtx.waitUntil(record())
  }
  return jsonText(c, link.list)
})

// Tracking -------------------------------------------------------------------

const EVENT_KINDS = new Set(TRACKED_EVENT_KINDS)
const EVENT_SOURCES = new Set(SITE_EVENT_SOURCES)
const EVENT_PAGES = new Set(SITE_PAGES)
const EVENT_CHANNELS = new Set(CHANNELS)

api.post('/tracking/events', async (c) => {
  const body = await bodyJson(c)
  const dropped = () => c.body(null, 204)
  // Checks the request can answer alone run before the response; every rule
  // that needs D1 (panel, link, product/item, hourly cap) runs after it, in
  // waitUntil, so beacons never wait on the database.
  if (isAutomatedUserAgent(c.req.header('User-Agent'))) {
    return dropped()
  }
  const kind = asString(body.kind)
  if (!EVENT_KINDS.has(kind)) {
    return dropped()
  }
  const source = body.source === undefined ? 'site' : asString(body.source)
  if (!EVENT_SOURCES.has(source)) {
    return dropped()
  }
  if (kind === 'page_view' && !EVENT_PAGES.has(asString(body.page))) {
    return dropped()
  }
  const token = asString(body.token)
  const productId = Number.isInteger(body.productId) ? body.productId : null
  const itemId = Number.isInteger(body.itemId) ? body.itemId : null
  if ((kind === 'product_view' || kind === 'quote_add') && productId === null) {
    return dropped()
  }
  if (kind === 'price_item_view' && itemId === null) {
    return dropped()
  }
  let query = null
  let results = null
  if (kind === 'search') {
    query = normalizeSearch(asString(body.query))
    if (!query) {
      return dropped()
    }
    results = Number.isFinite(body.results)
      ? Math.max(0, Math.min(10_000, Math.trunc(body.results)))
      : null
  }
  const record = async () => {
    const db = dbOf(c)
    // Every read this event needs rides in one batch, one trip to D1: the panel
    // user, the link, the product or item, and the hourly count. Which reads
    // run depends only on the body's shape, exactly as the sequential version
    // gated them; the drop rules below keep their original order.
    const userId = await verifySession(bearerToken(c.req.raw), c.env.SESSION_SECRET)
    const statements = []
    const slot = new Map()
    const queue = (name, statement) => {
      slot.set(name, statements.length)
      statements.push(statement)
    }
    if (userId) {
      queue('panel', db.select().from(users).where(eq(users.id, userId)).limit(1))
    }
    if (isLinkToken(token)) {
      queue(
        'link',
        db.select().from(priceListLinks).where(eq(priceListLinks.token, token)).limit(1),
      )
    }
    if ((kind === 'product_view' || kind === 'quote_add') && productId !== null) {
      queue(
        'product',
        db.select({ id: products.id }).from(products).where(eq(products.id, productId)).limit(1),
      )
    }
    if (kind === 'price_item_view' && itemId !== null) {
      queue('item', db.select().from(priceListItems).where(eq(priceListItems.id, itemId)).limit(1))
    }
    queue('hourly', hourlyEvents(db))
    const batched = await db.batch(statements)
    const read = (name) => (slot.has(name) ? batched[slot.get(name)] : [])
    const panelRow = read('panel')[0]
    const panel = panelRow && !panelRow.disabled ? panelRow : null
    const linkRow = read('link')[0]
    const link = isActiveLink(linkRow) ? linkRow : null
    // Panel accounts only record what they do through a client link.
    if (panel && !link) {
      return
    }
    if ((source === 'price_list' || kind === 'price_item_view') && !link) {
      return
    }
    let itemLabel = null
    if (kind === 'product_view' || kind === 'quote_add') {
      if (!read('product')[0]) {
        return
      }
    }
    if (kind === 'price_item_view') {
      const item = read('item')[0]
      if (!item) {
        return
      }
      itemLabel = item.model ? `${item.name} · ${item.model}` : item.name
    }
    if (read('hourly')[0].n >= HOURLY_EVENT_LIMIT) {
      return
    }
    await db.insert(siteEvents).values({
      createdAt: nowIso(),
      kind,
      source,
      productId: kind === 'product_view' || kind === 'quote_add' ? productId : null,
      itemId: kind === 'price_item_view' ? itemId : null,
      itemLabel: kind === 'price_item_view' ? itemLabel : null,
      query: kind === 'search' ? query : null,
      results: kind === 'search' ? results : null,
      linkId: link?.id ?? null,
      sessionId: asString(body.session).slice(0, 64) || null,
      page: kind === 'page_view' ? asString(body.page) : null,
      channel:
        kind === 'page_view' && EVENT_CHANNELS.has(asString(body.channel))
          ? asString(body.channel)
          : null,
      fromPanel: panel !== null,
    })
  }
  waitFor(c, record())
  return dropped()
})

const VITAL_METRICS = new Set(WEB_VITAL_METRICS)
const VITAL_RENDERERS = new Set(WEB_VITAL_RENDERERS)

// One atomic statement for the cap check, the read and the write: concurrent
// beacons cannot lose counts, and a day at the 20,000 cap inserts nothing.
// The bucket path binds as text (e.g. '$[7]'), never as a number. The update
// rebuilds the histogram at full length first, because json_set alone does
// not extend a short array — rows stored by older writers keep every count.
const webVitalUpsert = (bucketCount) => {
  const padded = Array.from(
    { length: bucketCount },
    (_, i) => `coalesce(json_extract(buckets, '$[${i}]'), 0)`,
  ).join(', ')
  return `INSERT INTO web_vitals_daily (day, route, release, renderer, metric, attribution, samples, buckets)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, 1, ?7
    WHERE coalesce((SELECT sum(samples) FROM web_vitals_daily WHERE day = ?1), 0) < 20000
    ON CONFLICT(day, route, release, renderer, metric, attribution) DO UPDATE SET
      samples = samples + 1,
      buckets = json_set(json_array(${padded}), ?8, coalesce(json_extract(buckets, ?8), 0) + 1)
    RETURNING samples`
}

api.post('/tracking/web-vitals', async (c) => {
  const body = await bodyJson(c)
  const dropped = () => c.body(null, 204)
  if (isAutomatedUserAgent(c.req.header('User-Agent'))) {
    return dropped()
  }
  const metric = asString(body.metric)
  const value = Number(body.value)
  if (!VITAL_METRICS.has(metric) || !Number.isFinite(value) || value < 0 || value > 3_600_000) {
    return dropped()
  }
  const route = asString(body.route)
  if (!route || route.length > 64 || !ROUTE_TEMPLATE.test(route)) {
    return dropped()
  }
  let release = asString(body.release).slice(0, 40)
  if (!/^[A-Za-z0-9._-]{1,40}$/.test(release)) {
    release = 'dev'
  }
  const renderer = asString(body.renderer)
  if (!VITAL_RENDERERS.has(renderer)) {
    return dropped()
  }
  let attribution = asString(body.attribution).toLowerCase().slice(0, 80)
  if (attribution && !/^[a-z0-9#._-]+$/.test(attribution)) {
    attribution = ''
  }
  const day = buenosAiresDay(new Date())
  const bucketCount = metric === 'cls' ? 12 : 17
  const index = bucketIndex(metric, value) - 1
  const buckets = new Array(bucketCount).fill(0)
  buckets[index] = 1
  // The panel check, the upsert and the sweep run after the response: the
  // beacon is answered as soon as its shape is valid, and the write lands in
  // waitUntil like the price-list visit counter.
  const record = async () => {
    if (await panelUser(c)) {
      return
    }
    const { results } = await c.env.DB.prepare(webVitalUpsert(bucketCount))
      .bind(
        day,
        route,
        release,
        renderer,
        metric,
        attribution,
        JSON.stringify(buckets),
        `$[${index}]`,
      )
      .all()
    if (results[0]?.samples === 1) {
      // First sample of a new row: the retention sweep rides along instead of
      // the DELETE every beacon used to pay for. Days past 399 are outside
      // every report window (at most 365), so a late sweep only delays storage.
      const cutoff = buenosAiresDay(new Date(Date.now() - 399 * DAY_MS))
      await c.env.DB.prepare('DELETE FROM web_vitals_daily WHERE day < ?').bind(cutoff).run()
    }
  }
  waitFor(c, record())
  return dropped()
})

// Metrics --------------------------------------------------------------------

const metricsSince = (c) =>
  new Date(Date.now() - clampDays(c.req.query('days')) * DAY_MS).toISOString()

api.get('/metrics/site', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  return jsonText(c, await siteMetricsJson(c.env.DB, metricsSince(c)))
})

api.get('/metrics/links', async (c) => {
  const user = await panelUser(c)
  if (!user) {
    return fail(c, 401, 'Panel session required')
  }
  const ownerId = user.role === 'admin' ? null : user.id
  return jsonText(c, await linkMetricsJson(c.env.DB, metricsSince(c), ownerId))
})

api.get('/metrics/web-vitals', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const sinceDay = buenosAiresDay(
    new Date(Date.now() - (clampDays(c.req.query('days')) - 1) * DAY_MS),
  )
  const report = JSON.parse(await webVitalsJson(c.env.DB, sinceDay))
  return c.json(summarizeWebVitals(report.groups, report.attribution, report.since))
})

// Sellers --------------------------------------------------------------------

api.get('/sellers', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const db = dbOf(c)
  const rows = await db
    .select()
    .from(users)
    .where(eq(users.role, 'seller'))
    .orderBy(asc(users.username))
  return c.json(rows.map(sellerRow))
})

api.post('/sellers', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const username = normalizePanelUsername(asString((await bodyJson(c)).username))
  if (!PANEL_USERNAME.test(username)) {
    return fail(c, 400, USERNAME_RULE_MESSAGE)
  }
  const db = dbOf(c)
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, username))
    .limit(1)
  if (existing) {
    return fail(c, 409, 'Ya existe una cuenta con ese usuario.')
  }
  const password = generatePassword()
  const row = {
    id: crypto.randomUUID(),
    username,
    passwordHash: await hashPassword(password),
    role: 'seller',
    disabled: false,
    createdAt: nowIso(),
    lastSignInAt: null,
  }
  await db.insert(users).values(row)
  return c.json({ seller: sellerRow(row), password }, 201)
})

async function sellerByUsername(db, username) {
  const [row] = await db
    .select()
    .from(users)
    .where(and(eq(users.username, username), eq(users.role, 'seller')))
    .limit(1)
  return row ?? null
}

api.post('/sellers/:username/reset', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const db = dbOf(c)
  const seller = await sellerByUsername(db, normalizePanelUsername(c.req.param('username')))
  if (!seller) {
    return fail(c, 404, 'No existe un vendedor con ese usuario.')
  }
  const password = generatePassword()
  await db
    .update(users)
    .set({ passwordHash: await hashPassword(password) })
    .where(eq(users.id, seller.id))
  return c.json({ password })
})

api.post('/sellers/:username/disable', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const db = dbOf(c)
  const seller = await sellerByUsername(db, normalizePanelUsername(c.req.param('username')))
  if (!seller) {
    return fail(c, 404, 'No existe un vendedor con ese usuario.')
  }
  await db.update(users).set({ disabled: true }).where(eq(users.id, seller.id))
  return c.json({ ok: true })
})

api.post('/sellers/:username/enable', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const db = dbOf(c)
  const seller = await sellerByUsername(db, normalizePanelUsername(c.req.param('username')))
  if (!seller) {
    return fail(c, 404, 'No existe un vendedor con ese usuario.')
  }
  await db.update(users).set({ disabled: false }).where(eq(users.id, seller.id))
  return c.json({ ok: true })
})

export default api
