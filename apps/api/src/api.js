// Worker HTTP API (#103): every Backend contract from src/lib/backend.ts
// over D1, plus anonymous tracking and the public /lista/:token read.
// Authorization mirrors the Supabase RLS/RPC rules exactly:
// - catalog, site settings, and price-list reads are public;
// - catalog writes, site sections, price-list items/imports, metrics, and
//   seller accounts are admin-only;
// - links are panel-only (sellers see and revoke only their own, create
//   with a 30/day limit and no never-expiring links; delete is admin-only);
// - tracking drops bots, panel activity without a client link, and
//   price-list activity without a valid link.
// The frontend adapter that consumes this API is #104; nothing here flips
// production traffic.
import { and, asc, desc, eq, gte, lt } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import {
  PANEL_USERNAME,
  clearSessionCookie,
  generatePassword,
  hashPassword,
  normalizePanelUsername,
  panelUserFromRequest,
  sessionCookie,
  signSession,
  toPanelUser,
  verifyPassword,
} from './auth.js'
import {
  aggregateLinkMetrics,
  aggregateSiteMetrics,
  aggregateWebVitals,
  bucketIndex,
  buenosAiresDay,
  clampDays,
  isAutomatedUserAgent,
} from './metrics.js'
import {
  categories,
  priceListItems,
  priceListLinks,
  priceListSettings,
  products,
  siteEvents,
  siteSettings,
  users,
  webVitalsDaily,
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
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
  }),
)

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

async function validLink(db, token) {
  if (!token || typeof token !== 'string' || token.length > 64) {
    return null
  }
  const [row] = await db
    .select()
    .from(priceListLinks)
    .where(eq(priceListLinks.token, token))
    .limit(1)
  if (!row || row.revokedAt || row.invalidated) {
    return null
  }
  if (row.expiresAt && Date.parse(row.expiresAt) <= Date.now()) {
    return null
  }
  return row
}

async function hourlyEventCount(db) {
  const since = new Date(Date.now() - 3_600_000).toISOString()
  const rows = await db
    .select({ id: siteEvents.id })
    .from(siteEvents)
    .where(gte(siteEvents.createdAt, since))
  return rows.length
}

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
  c.header('Set-Cookie', sessionCookie(await signSession(row.id, c.env.SESSION_SECRET)))
  return c.json(toPanelUser(row))
})

api.get('/auth/session', async (c) => c.json({ user: await panelUser(c) }))

api.post('/auth/logout', (c) => {
  c.header('Set-Cookie', clearSessionCookie())
  return c.json({ ok: true })
})

// Catalog ------------------------------------------------------------------

api.get('/catalog/products', async (c) => {
  const db = dbOf(c)
  const rows = await db.select().from(products).orderBy(desc(products.createdAt), desc(products.id))
  return c.json(rows.map((row) => productRow(row)))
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

api.get('/catalog/referenced-media-urls', async (c) => {
  if (!(await panelUser(c))) {
    return fail(c, 401, 'Panel session required')
  }
  const db = dbOf(c)
  const productRows = await db.select().from(products)
  const urls = productRows.flatMap((row) => [
    ...(row.images ?? []),
    ...(row.contents ?? []),
    ...(row.videos ?? []),
  ])
  const settings = await db.select().from(siteSettings)
  for (const setting of settings) {
    const value = setting.value
    if (setting.key === 'hero' && Array.isArray(value)) {
      urls.push(...value.map((slide) => slide?.src).filter((src) => typeof src === 'string'))
    }
    if (setting.key === 'videos' && isRecord(value) && Array.isArray(value.items)) {
      urls.push(...value.items.map((item) => item?.url).filter((url) => typeof url === 'string'))
    }
    if (setting.key === 'clients' && Array.isArray(value)) {
      urls.push(...value.map((client) => client?.logo).filter((logo) => typeof logo === 'string'))
    }
  }
  return c.json(urls)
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
    const [row] = await db
      .update(products)
      .set({ ...fields, updatedAt: nowIso() })
      .where(eq(products.id, id))
      .returning()
    if (!row) {
      return fail(c, 404, 'Product not found')
    }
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
  const [row] = await db.delete(products).where(eq(products.id, id)).returning({ id: products.id })
  if (!row) {
    return fail(c, 404, 'Product not found')
  }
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
  const [row] = await db
    .delete(categories)
    .where(eq(categories.id, id))
    .returning({ id: categories.id })
  if (!row) {
    return fail(c, 404, 'Category not found')
  }
  return c.body(null, 204)
})

// Site sections ------------------------------------------------------------

const SITE_SECTION_KEYS = new Set([
  'hero',
  'videos',
  'contact',
  'category_order',
  'clients',
  'clients_visible',
])
const WEB_URL = /^https?:\/\//

/** Mirrors the save_site_section SQL checks (supabase/migrations). */
function siteSectionProblem(key, value) {
  if (!SITE_SECTION_KEYS.has(key)) {
    return 'Invalid setting'
  }
  if (new TextEncoder().encode(JSON.stringify(value ?? null)).length > 262_144) {
    return 'Content too large'
  }
  if (key === 'hero') {
    if (!Array.isArray(value)) {
      return 'Expected array'
    }
    if (
      value.length < 1 ||
      value.some(
        (s) =>
          !isRecord(s) ||
          !['image', 'video'].includes(s.type ?? '') ||
          !WEB_URL.test(asString(s.src)) ||
          !asString(s.title) ||
          !/^\/[^/]/.test(asString(s.productRoute)),
      )
    ) {
      return 'Invalid hero slides'
    }
  }
  if (key === 'videos') {
    if (!isRecord(value)) {
      return 'Expected object'
    }
    if (
      !Array.isArray(value.items) ||
      !WEB_URL.test(asString(value.channelUrl)) ||
      value.items.some((v) => !isRecord(v) || !asString(v.title) || !WEB_URL.test(asString(v.url)))
    ) {
      return 'Invalid videos'
    }
  }
  if (key === 'contact') {
    if (!isRecord(value)) {
      return 'Expected object'
    }
    if (
      !/^[0-9]{8,15}$/.test(asString(value.phone)) ||
      !asString(value.phoneLabel) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(asString(value.email)) ||
      !WEB_URL.test(asString(value.instagram)) ||
      !WEB_URL.test(asString(value.facebook))
    ) {
      return 'Invalid contact settings'
    }
  }
  if (key === 'category_order') {
    if (!Array.isArray(value)) {
      return 'Expected array'
    }
    if (value.some((id) => !/^[1-9][0-9]*$/.test(String(id)))) {
      return 'Invalid category IDs'
    }
  }
  if (key === 'clients') {
    if (!Array.isArray(value)) {
      return 'Expected array'
    }
    if (value.length > 100) {
      return 'Too many clients'
    }
    if (
      value.some(
        (client) =>
          !isRecord(client) ||
          typeof client.id !== 'string' ||
          !client.id ||
          typeof client.company !== 'string' ||
          codePoints(client.company.trim()) < 1 ||
          codePoints(client.company.trim()) > 160 ||
          typeof client.logo !== 'string' ||
          typeof client.link !== 'string' ||
          (client.logo !== '' && !WEB_URL.test(client.logo)) ||
          (client.link !== '' && !WEB_URL.test(client.link)),
      )
    ) {
      return 'Invalid clients'
    }
    if (new Set(value.map((client) => client.id)).size !== value.length) {
      return 'Duplicate client IDs'
    }
  }
  if (key === 'clients_visible' && typeof value !== 'boolean') {
    return 'Invalid clients visibility'
  }
  return null
}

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
  return c.json({ key, value })
})

// Price list ----------------------------------------------------------------

const PRICE_PER = new Set(['', 'unit', 'pack', 'kit'])
const ITEM_LIMITS = { sector: 60, family: 60, name: 160, model: 80, packType: 40, packQty: 100_000 }

/** Normalized draft or the first problem, mirroring preparePriceListItem. */
function prepareItem(input) {
  if (!isRecord(input)) {
    return { error: 'Invalid item' }
  }
  const draft = {
    sector: asString(input.sector).trim(),
    family: asString(input.family).trim(),
    name: asString(input.name).trim(),
    model: asString(input.model).trim(),
    price: input.price === null || input.price === undefined ? null : Number(input.price),
    pricePer: asString(input.price_per ?? input.pricePer).trim(),
    packType: asString(input.pack_type ?? input.packType).trim(),
    packQty:
      input.pack_qty === null || input.pack_qty === undefined
        ? null
        : Number(input.pack_qty ?? input.packQty),
    packArea:
      input.pack_area === null || input.pack_area === undefined
        ? null
        : Number(input.pack_area ?? input.packArea),
    isNew: (input.is_new ?? input.isNew) === true,
    image: asString(input.image).trim(),
  }
  if (!draft.sector || !draft.family || !draft.name) {
    return { error: 'sector, familia y nombre son obligatorios.' }
  }
  for (const [field, max] of [
    ['sector', ITEM_LIMITS.sector],
    ['family', ITEM_LIMITS.family],
    ['name', ITEM_LIMITS.name],
    ['model', ITEM_LIMITS.model],
    ['packType', ITEM_LIMITS.packType],
  ]) {
    if (codePoints(draft[field]) > max) {
      return { error: `El campo ${field} supera los ${max} caracteres.` }
    }
  }
  if (
    draft.packQty !== null &&
    (!Number.isInteger(draft.packQty) || draft.packQty < 1 || draft.packQty > ITEM_LIMITS.packQty)
  ) {
    return { error: `la cantidad debe ser un número entero entre 1 y ${ITEM_LIMITS.packQty}.` }
  }
  if (draft.packArea !== null && (!Number.isFinite(draft.packArea) || draft.packArea <= 0)) {
    return { error: 'los m2 deben ser un número mayor a 0.' }
  }
  if (draft.price !== null && (!Number.isFinite(draft.price) || draft.price < 0)) {
    return { error: 'el precio debe ser un número mayor o igual a 0.' }
  }
  if (!PRICE_PER.has(draft.pricePer)) {
    return { error: 'precio_por debe ser unidad, embalaje, kit o vacío.' }
  }
  if (draft.pricePer === 'pack' && !draft.packQty) {
    return { error: 'el precio es por embalaje pero falta la cantidad.' }
  }
  if (draft.image && !/^(https:\/\/|\/)/.test(draft.image)) {
    return { error: 'la imagen debe ser una URL https o una ruta del sitio.' }
  }
  return { draft }
}

const itemValues = (draft, extra = {}) => ({
  sector: draft.sector,
  family: draft.family,
  name: draft.name,
  model: draft.model,
  price: draft.price,
  pricePer: draft.pricePer,
  packType: draft.packType,
  packQty: draft.packQty,
  packArea: draft.packArea,
  isNew: draft.isNew,
  image: draft.image,
  ...extra,
})

api.get('/price-list/items', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const db = dbOf(c)
  const rows = await db
    .select()
    .from(priceListItems)
    .orderBy(asc(priceListItems.sort), asc(priceListItems.id))
  return c.json(rows.map(itemRow))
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
  const { draft, error } = prepareItem(body)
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
  const { draft, error } = prepareItem(await bodyJson(c))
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
  if (!Array.isArray(body.items) || body.items.length > 2000) {
    return fail(c, 400, 'Invalid price list')
  }
  const drafts = []
  for (const [index, item] of body.items.entries()) {
    const { draft, error } = prepareItem(item)
    if (error) {
      return fail(c, 400, error)
    }
    drafts.push({ draft, sort: index + 1 })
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
  const statements = [db.delete(priceListItems)]
  for (const { draft, sort } of drafts) {
    statements.push(db.insert(priceListItems).values(itemValues(draft, { sort, updatedAt: ts })))
  }
  statements.push(
    db
      .insert(priceListSettings)
      .values({ id: 1, updatedOn, sectors: sectors ?? [] })
      .onConflictDoUpdate({
        target: priceListSettings.id,
        set: sectors === undefined ? { updatedOn } : { updatedOn, sectors },
      }),
  )
  // Publishing a new list invalidates every outstanding link (replace_price_list):
  // unexpired links also get revoked_at stamped; expired ones keep theirs.
  const outstanding = await db
    .select()
    .from(priceListLinks)
    .where(eq(priceListLinks.invalidated, false))
  for (const link of outstanding) {
    const stillValid = !link.expiresAt || Date.parse(link.expiresAt) > Date.now()
    statements.push(
      db
        .update(priceListLinks)
        .set({ invalidated: true, revokedAt: stillValid ? (link.revokedAt ?? ts) : link.revokedAt })
        .where(eq(priceListLinks.id, link.id)),
    )
  }
  for (let i = 0; i < statements.length; i += 100) {
    await db.batch(statements.slice(i, i + 100))
  }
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
  if (codePoints(label) < 1 || codePoints(label) > 120) {
    return fail(c, 400, 'Invalid label')
  }
  const days = body.days === undefined ? null : body.days
  if (days === null) {
    if (user.role !== 'admin') {
      return fail(c, 400, 'Invalid duration')
    }
  } else if (!Number.isInteger(days) || days < 1 || days > 90) {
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
    if (today.length >= 30) {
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
  const [row] = await db
    .delete(priceListLinks)
    .where(eq(priceListLinks.id, c.req.param('id')))
    .returning({ id: priceListLinks.id })
  if (!row) {
    return fail(c, 404, 'Link not found')
  }
  return c.body(null, 204)
})

api.get('/price-list/:token', async (c) => {
  const db = dbOf(c)
  const token = c.req.param('token')
  const link = await validLink(db, token)
  if (!link) {
    return fail(c, 404, 'No se pudo cargar la lista de precios')
  }
  const session = c.req.query('session') || c.req.header('x-tracking-session') || null
  if (
    session &&
    !isAutomatedUserAgent(c.req.header('User-Agent')) &&
    (await hourlyEventCount(db)) < 5000
  ) {
    const user = await panelUser(c)
    await db.insert(siteEvents).values({
      createdAt: nowIso(),
      kind: 'price_list_view',
      source: 'price_list',
      linkId: link.id,
      sessionId: session.slice(0, 64) || null,
      fromPanel: user !== null,
    })
  }
  const [settings] = await db
    .select()
    .from(priceListSettings)
    .where(eq(priceListSettings.id, 1))
    .limit(1)
  const items = await db
    .select()
    .from(priceListItems)
    .orderBy(asc(priceListItems.sort), asc(priceListItems.id))
  return c.json({
    updated_on: settings?.updatedOn ?? null,
    sectors: settings?.sectors ?? [],
    items: items.map(itemRow),
  })
})

// Tracking -------------------------------------------------------------------

const EVENT_KINDS = new Set([
  'page_view',
  'product_view',
  'price_item_view',
  'search',
  'whatsapp_click',
  'quote_add',
])
const EVENT_SOURCES = new Set(['site', 'price_list'])
const EVENT_PAGES = new Set([
  'home',
  'catalog',
  'product',
  'about',
  'videos',
  'support',
  'price_list',
  'other',
])
const EVENT_CHANNELS = new Set([
  'direct',
  'google',
  'search',
  'instagram',
  'facebook',
  'whatsapp',
  'youtube',
  'price_list',
  'other',
])

api.post('/tracking/events', async (c) => {
  const db = dbOf(c)
  const body = await bodyJson(c)
  const dropped = () => c.body(null, 204)
  const userAgent = c.req.header('User-Agent')
  const panel = await panelUser(c)
  const link = body.token ? await validLink(db, asString(body.token)) : null
  // Panel accounts only record what they do through a client link.
  if (panel && !link) {
    return dropped()
  }
  if (isAutomatedUserAgent(userAgent)) {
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
  if ((source === 'price_list' || kind === 'price_item_view') && !link) {
    return dropped()
  }
  let productId = null
  let itemLabel = null
  let itemId = null
  if (kind === 'product_view' || kind === 'quote_add') {
    productId = Number.isInteger(body.productId) ? body.productId : null
    const [product] =
      productId === null
        ? []
        : await db
            .select({ id: products.id })
            .from(products)
            .where(eq(products.id, productId))
            .limit(1)
    if (!product) {
      return dropped()
    }
  }
  if (kind === 'price_item_view') {
    itemId = Number.isInteger(body.itemId) ? body.itemId : null
    const [item] =
      itemId === null
        ? []
        : await db.select().from(priceListItems).where(eq(priceListItems.id, itemId)).limit(1)
    if (!item) {
      return dropped()
    }
    itemLabel = item.model ? `${item.name} · ${item.model}` : item.name
  }
  let query = null
  let results = null
  if (kind === 'search') {
    query = asString(body.query).trim().toLowerCase().slice(0, 80) || null
    if (!query || query.length < 2) {
      return dropped()
    }
    results = Number.isFinite(body.results)
      ? Math.max(0, Math.min(10_000, Math.trunc(body.results)))
      : null
  }
  if ((await hourlyEventCount(db)) >= 5000) {
    return dropped()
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
  return dropped()
})

const WEB_VITAL_METRICS = new Set(['lcp', 'inp', 'cls', 'ttfb', 'nav'])
const WEB_VITAL_RENDERERS = new Set(['react-dom', 'redact'])
const ROUTE_TEMPLATE = /^\/([a-z0-9-]+|\$[a-z]*)(\/([a-z0-9-]+|\$[a-z]*))*$/

api.post('/tracking/web-vitals', async (c) => {
  const db = dbOf(c)
  const body = await bodyJson(c)
  const dropped = () => c.body(null, 204)
  if (await panelUser(c)) {
    return dropped()
  }
  if (isAutomatedUserAgent(c.req.header('User-Agent'))) {
    return dropped()
  }
  const metric = asString(body.metric)
  const value = Number(body.value)
  if (!WEB_VITAL_METRICS.has(metric) || !Number.isFinite(value) || value < 0 || value > 3_600_000) {
    return dropped()
  }
  const route = asString(body.route)
  if (!route || route.length > 64 || !(route === '/' || ROUTE_TEMPLATE.test(route))) {
    return dropped()
  }
  let release = asString(body.release).slice(0, 40)
  if (!/^[A-Za-z0-9._-]{1,40}$/.test(release)) {
    release = 'dev'
  }
  const renderer = asString(body.renderer)
  if (!WEB_VITAL_RENDERERS.has(renderer)) {
    return dropped()
  }
  let attribution = asString(body.attribution).toLowerCase().slice(0, 80)
  if (attribution && !/^[a-z0-9#._-]+$/.test(attribution)) {
    attribution = ''
  }
  const day = buenosAiresDay(new Date())
  const todayRows = await db
    .select({ samples: webVitalsDaily.samples })
    .from(webVitalsDaily)
    .where(eq(webVitalsDaily.day, day))
  if (todayRows.reduce((sum, row) => sum + row.samples, 0) >= 20_000) {
    return dropped()
  }
  const bucketCount = metric === 'cls' ? 12 : 17
  const index = bucketIndex(metric, value) - 1
  const identity = and(
    eq(webVitalsDaily.day, day),
    eq(webVitalsDaily.route, route),
    eq(webVitalsDaily.release, release),
    eq(webVitalsDaily.renderer, renderer),
    eq(webVitalsDaily.metric, metric),
    eq(webVitalsDaily.attribution, attribution),
  )
  const [existing] = await db.select().from(webVitalsDaily).where(identity).limit(1)
  if (existing) {
    const buckets = [...existing.buckets]
    while (buckets.length < bucketCount) {
      buckets.push(0)
    }
    buckets[index]++
    await db
      .update(webVitalsDaily)
      .set({ samples: existing.samples + 1, buckets })
      .where(identity)
  } else {
    const buckets = new Array(bucketCount).fill(0)
    buckets[index] = 1
    await db.insert(webVitalsDaily).values({
      day,
      route,
      release,
      renderer,
      metric,
      attribution,
      samples: 1,
      buckets,
    })
  }
  const cutoff = buenosAiresDay(new Date(Date.now() - 399 * DAY_MS))
  await db.delete(webVitalsDaily).where(lt(webVitalsDaily.day, cutoff))
  return dropped()
})

// Metrics --------------------------------------------------------------------

const eventRow = (row) => ({
  ...row,
  created_at: row.createdAt,
  product_id: row.productId,
  item_id: row.itemId,
  item_label: row.itemLabel,
  link_id: row.linkId,
  session_id: row.sessionId,
  from_panel: row.fromPanel,
})

const aggregateProduct = (row) => ({ id: row.id, model: row.model, category_id: row.categoryId })

async function eventsSince(db, days) {
  const since = new Date(Date.now() - clampDays(days) * DAY_MS).toISOString()
  const rows = await db.select().from(siteEvents).where(gte(siteEvents.createdAt, since))
  return rows.map(eventRow)
}

api.get('/metrics/site', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const db = dbOf(c)
  const days = c.req.query('days')
  const events = await eventsSince(db, days)
  const productRows = await db.select().from(products)
  const categoryRows = await db.select().from(categories)
  const [earliest] = await db
    .select({ createdAt: siteEvents.createdAt })
    .from(siteEvents)
    .orderBy(asc(siteEvents.createdAt))
    .limit(1)
  return c.json(
    aggregateSiteMetrics(events, {
      products: productRows.map(aggregateProduct),
      categories: categoryRows,
      links: aggregateLinkMetrics(events, { products: productRows.map(aggregateProduct) }),
      trackingSince: earliest ? buenosAiresDay(earliest.createdAt) : null,
    }),
  )
})

api.get('/metrics/links', async (c) => {
  const user = await panelUser(c)
  if (!user) {
    return fail(c, 401, 'Panel session required')
  }
  const db = dbOf(c)
  const events = await eventsSince(db, c.req.query('days'))
  const productRows = await db.select().from(products)
  let visibleLinkIds = null
  if (user.role === 'seller') {
    const own = await db
      .select({ id: priceListLinks.id })
      .from(priceListLinks)
      .where(eq(priceListLinks.createdBy, user.id))
    visibleLinkIds = new Set(own.map((row) => row.id))
  }
  return c.json(
    aggregateLinkMetrics(events, { products: productRows.map(aggregateProduct), visibleLinkIds }),
  )
})

api.get('/metrics/web-vitals', async (c) => {
  if (!(await adminUser(c))) {
    return fail(c, 403, 'Admin session required')
  }
  const db = dbOf(c)
  const sinceDay = buenosAiresDay(
    new Date(Date.now() - (clampDays(c.req.query('days')) - 1) * DAY_MS),
  )
  const rows = await db.select().from(webVitalsDaily).where(gte(webVitalsDaily.day, sinceDay))
  return c.json(aggregateWebVitals(rows))
})

// Sellers --------------------------------------------------------------------

const USERNAME_RULE_MESSAGE =
  'El usuario debe tener de 2 a 40 letras minúsculas, números, "-" o "_".'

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
