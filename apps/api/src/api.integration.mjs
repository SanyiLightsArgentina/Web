// Miniflare integration tests for the D1 Worker API (#103). Run with
// `bun run test:api` (node --test): a real Worker + D1/R2 bindings, the
// drizzle migration applied, seeded panel users and catalog rows. Proves
// every authorization boundary.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { api } from './api.js'
import { hashPassword } from './auth.js'
import { startWorker } from './local-worker.mjs'
import { buenosAiresDay } from './metrics.js'

const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36'
const BOT_UA = 'Googlebot/2.1 (+http://www.google.com/bot.html)'

let mf
let db

async function seedUser(id, username, password, role, disabled = false) {
  await db
    .prepare(
      'INSERT INTO users (id, username, password_hash, role, disabled, created_at, last_sign_in_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      id,
      username,
      await hashPassword(password),
      role,
      disabled ? 1 : 0,
      '2026-01-01T00:00:00.000Z',
      null,
    )
    .run()
}

before(async () => {
  ;({ mf, db } = await startWorker())
  await seedUser('admin-1', 'admin', 'admin-pass', 'admin')
  await seedUser('seller-1', 'vendedor1', 'seller-pass', 'seller')
  await seedUser('seller-2', 'vendedor2', 'seller-pass', 'seller')
  await seedUser('seller-3', 'vendedor3', 'seller-pass', 'seller')
  await seedUser('seller-disabled', 'vendedorx', 'seller-pass', 'seller', true)
  await db
    .prepare('INSERT INTO categories (id, name, created_at) VALUES (1, ?, ?)')
    .bind('Beams', '2026-01-01T00:00:00.000Z')
    .run()
  await db
    .prepare(
      `INSERT INTO products (id, model, description, images, contents, videos, new, created_at, updated_at, technical_description, category_id)
       VALUES (1, 'SPL-1', 'Beam', '["https://media.test/media/product-images/products/SPL-1/x.png/optimized-v1/detail.webp"]', '[]', '[]', 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 'Tech specs', 1)`,
    )
    .run()
  await db
    .prepare(
      `INSERT INTO site_settings (key, value, updated_at) VALUES ('hero', '[{"type":"image","src":"https://example.com/hero.webp","title":"Hero","subtitle":"","productRoute":"/productos","new":false}]', '2026-01-01T00:00:00.000Z')`,
    )
    .run()
  await db
    .prepare(
      `INSERT INTO price_list_settings (id, updated_on, sectors) VALUES (1, '2026-01-01', '["Audio"]')`,
    )
    .run()
  await db
    .prepare(
      `INSERT INTO price_list_items (id, sort, sector, family, name, model, price, price_per, pack_type, pack_qty, pack_area, is_new, image, updated_at)
       VALUES (1, 1, 'Audio', 'Beams', 'Item A', 'SPL-1', 100, '', '', NULL, NULL, 0, '', '2026-01-01T00:00:00.000Z')`,
    )
    .run()
  await db
    .prepare(
      `INSERT INTO price_list_links (id, token, label, created_at, revoked_at, expires_at, invalidated, created_by, seller)
       VALUES ('link-expired', 'expired-token', 'Old', '2026-01-01T00:00:00.000Z', NULL, '2026-01-02T00:00:00.000Z', 0, NULL, NULL)`,
    )
    .run()
  // vendedor3 already spent today's 30-link allowance (seeded directly).
  for (let i = 0; i < 30; i++) {
    await db
      .prepare(
        `INSERT INTO price_list_links (id, token, label, created_at, revoked_at, expires_at, invalidated, created_by, seller)
         VALUES (?, ?, 'Seeded', ?, NULL, NULL, 0, 'seller-3', 'vendedor3')`,
      )
      .bind(`link-seed-${i}`, `seed-token-${i}`, new Date().toISOString())
      .run()
  }
})

after(async () => {
  await mf?.dispose()
})

function parseJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

async function call(path, { method = 'GET', body, token, ua = BROWSER_UA, headers = {} } = {}) {
  const requestHeaders = { 'User-Agent': ua, ...headers }
  if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json'
  }
  if (token) {
    requestHeaders.Authorization = `Bearer ${token}`
  }
  const res = await mf.dispatchFetch(`http://api.test${path}`, {
    method,
    headers: requestHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  const json = parseJson(text)
  return { status: res.status, json, headers: res.headers, text }
}

async function login(username, password) {
  const res = await call('/auth/login', { method: 'POST', body: { username, password } })
  assert.equal(res.status, 200, `login ${username}: ${res.text}`)
  assert.equal(res.headers.get('set-cookie'), null, 'sessions never depend on a cookie')
  return res.json
}

async function trackEvent(body, opts = {}) {
  return call('/tracking/events', { method: 'POST', body, ...opts })
}

async function trackVital(body, opts = {}) {
  return call('/tracking/web-vitals', { method: 'POST', body, ...opts })
}

async function eventCount() {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM site_events').first()
  return row.n
}

/** A price-list visit is recorded after its response, so give it a moment. */
async function eventCountReaches(expected, message) {
  for (let i = 0; i < 100 && (await eventCount()) < expected; i++) {
    await setTimeout(20)
  }
  assert.equal(await eventCount(), expected, message)
}

/** Tracking writes land after the 204; let background work finish before judging a drop. */
async function settledEventCount() {
  await setTimeout(200)
  return eventCount()
}

async function firstVitalRow() {
  return db
    .prepare("SELECT samples, buckets FROM web_vitals_daily WHERE route = '/' AND metric = 'lcp'")
    .first()
}

async function policy(path, options) {
  return (await call(path, options)).headers.get('cache-control')
}

/** The same D1, counting how many times something waits on it. */
function countingDb() {
  const trips = { n: 0 }
  const originals = new WeakMap()
  const statement = (original) => {
    const wrapped = {
      bind: (...args) => statement(original.bind(...args)),
    }
    for (const method of ['all', 'first', 'raw', 'run']) {
      wrapped[method] = (...args) => {
        trips.n++
        return original[method](...args)
      }
    }
    originals.set(wrapped, original)
    return wrapped
  }
  const DB = {
    prepare: (query) => statement(db.prepare(query)),
    batch(statements) {
      trips.n++
      return db.batch(statements.map((wrapped) => originals.get(wrapped)))
    },
  }
  return { DB, trips }
}

void test('D1 Worker API (#103)', async (t) => {
  let adminToken
  let sellerToken
  let seller2Token
  let sellerLink
  let adminLink

  await t.test('public catalog reads need no session', async () => {
    const health = await call('/health')
    assert.equal(health.status, 200)
    assert.deepEqual(health.json, { ok: true })

    const products = await call('/catalog/products')
    assert.equal(products.status, 200)
    assert.equal(products.json[0].model, 'SPL-1')
    assert.equal(products.json[0].technical_description, undefined)
    assert.equal(products.json[0].new, false)

    const detail = await call('/catalog/products/SPL-1')
    assert.deepEqual(detail.json, { technical_description: 'Tech specs' })
    assert.equal((await call('/catalog/products/NOPE')).status, 404)

    const categories = await call('/catalog/categories')
    assert.deepEqual(categories.json, [
      { id: 1, name: 'Beams', created_at: '2026-01-01T00:00:00.000Z' },
    ])

    const settings = await call('/catalog/site-settings')
    assert.equal(settings.json[0].key, 'hero')
    assert.equal(settings.json[0].value[0].title, 'Hero')
  })

  await t.test('panel auth: login, session, tampering, disabled accounts', async () => {
    assert.equal(
      (await call('/auth/login', { method: 'POST', body: { username: 'admin', password: 'nope' } }))
        .status,
      401,
    )
    assert.equal(
      (
        await call('/auth/login', {
          method: 'POST',
          body: { username: 'Bad User!', password: 'x' },
        })
      ).status,
      401,
    )
    assert.equal(
      (
        await call('/auth/login', {
          method: 'POST',
          body: { username: 'vendedorx', password: 'seller-pass' },
        })
      ).status,
      401,
      'disabled seller cannot sign in',
    )

    const admin = await login('admin', 'admin-pass')
    adminToken = admin.token
    assert.deepEqual(admin.user, { id: 'admin-1', username: 'admin', role: 'admin' })
    sellerToken = (await login('vendedor1', 'seller-pass')).token
    seller2Token = (await login('vendedor2', 'seller-pass')).token

    const session = await call('/auth/session', { token: sellerToken })
    assert.deepEqual(session.json.user, { id: 'seller-1', username: 'vendedor1', role: 'seller' })
    const anonymous = await call('/auth/session')
    assert.equal(anonymous.json.user, null)
    const tampered = await call('/auth/session', { token: `${sellerToken}x` })
    assert.equal(tampered.json.user, null)
  })

  await t.test('catalog writes are admin-only', async () => {
    const draft = {
      model: 'SPL-2',
      description: 'Wash',
      category_id: 1,
      images: [],
      contents: [],
      videos: [],
      new: true,
    }
    assert.equal((await call('/catalog/products', { method: 'POST', body: draft })).status, 403)
    assert.equal(
      (await call('/catalog/products', { method: 'POST', body: draft, token: sellerToken })).status,
      403,
    )
    const created = await call('/catalog/products', {
      method: 'POST',
      body: draft,
      token: adminToken,
    })
    assert.equal(created.status, 201)
    assert.equal(created.json.new, true)
    assert.equal(
      (await call('/catalog/products', { method: 'POST', body: draft, token: adminToken })).status,
      409,
    )

    const patched = await call('/catalog/products/2', {
      method: 'PATCH',
      body: { description: 'Wash v2' },
      token: adminToken,
    })
    assert.equal(patched.json.description, 'Wash v2')

    const category = await call('/catalog/categories', {
      method: 'POST',
      body: { name: 'Temp' },
      token: adminToken,
    })
    assert.equal(category.status, 201)
    assert.equal(
      (
        await call(`/catalog/categories/${category.json.id}`, {
          method: 'DELETE',
          token: adminToken,
        })
      ).status,
      204,
    )
    assert.equal(
      (await call('/catalog/categories/1', { method: 'DELETE', token: adminToken })).status,
      409,
      'a category with products stays',
    )
    assert.equal(
      (await call('/catalog/products/999', { method: 'PATCH', body: draft, token: adminToken }))
        .status,
      404,
    )
  })

  await t.test('site sections validate like save_site_section', async () => {
    const hero = [
      {
        type: 'image',
        src: 'https://example.com/a.webp',
        title: 'T',
        subtitle: '',
        productRoute: '/productos',
        new: false,
      },
    ]
    assert.equal(
      (
        await call('/site-sections/hero', {
          method: 'PUT',
          body: { value: hero },
          token: sellerToken,
        })
      ).status,
      403,
    )
    assert.equal(
      (
        await call('/site-sections/hero', {
          method: 'PUT',
          body: { value: [{ ...hero[0], src: 'notaurl' }] },
          token: adminToken,
        })
      ).status,
      400,
    )
    assert.equal(
      (
        await call('/site-sections/hero', {
          method: 'PUT',
          body: { value: hero },
          token: adminToken,
        })
      ).status,
      200,
    )
    assert.equal(
      (
        await call('/site-sections/bogus', {
          method: 'PUT',
          body: { value: [] },
          token: adminToken,
        })
      ).status,
      400,
    )
    assert.equal(
      (
        await call('/site-sections/contact', {
          method: 'PUT',
          body: {
            value: {
              phone: 'abc',
              phoneLabel: 'x',
              email: 'a@b.co',
              address: '',
              city: '',
              hours: '',
              instagram: 'https://i.example/',
              facebook: 'https://f.example/',
            },
          },
          token: adminToken,
        })
      ).status,
      400,
    )
    assert.equal(
      (
        await call('/site-sections/clients_visible', {
          method: 'PUT',
          body: { value: 'yes' },
          token: adminToken,
        })
      ).status,
      400,
    )
  })

  await t.test('price-list items are admin-only and validated', async () => {
    const valid = {
      sector: 'Audio',
      family: 'Beams',
      name: 'Item B',
      model: '',
      price: 50,
      price_per: '',
      pack_type: '',
      pack_qty: null,
      pack_area: null,
      is_new: false,
      image: '',
    }
    assert.equal((await call('/price-list/items', { token: sellerToken })).status, 403)
    assert.equal((await call('/price-list/items', { token: adminToken })).status, 200)
    assert.equal(
      (
        await call('/price-list/items', {
          method: 'POST',
          body: { ...valid, price_per: 'pack' },
          token: adminToken,
        })
      ).status,
      400,
      'pack pricing needs a quantity',
    )
    const created = await call('/price-list/items', {
      method: 'POST',
      body: { ...valid, sort: 9 },
      token: adminToken,
    })
    assert.equal(created.status, 201)
    assert.equal(
      (
        await call(`/price-list/items/${created.json.id}`, {
          method: 'DELETE',
          token: adminToken,
        })
      ).status,
      204,
    )
  })

  await t.test(
    'link rules: seller ownership, durations, daily limit, delete is admin-only',
    async () => {
      assert.equal(
        (
          await call('/price-list/links', {
            method: 'POST',
            body: { label: 'X', days: null },
            token: sellerToken,
          })
        ).status,
        400,
        'sellers cannot make never-expiring links',
      )
      assert.equal(
        (await call('/price-list/links', { method: 'POST', body: { label: 'X', days: 7 } })).status,
        401,
      )

      const created = await call('/price-list/links', {
        method: 'POST',
        body: { label: 'Cliente Uno', days: 7 },
        token: sellerToken,
      })
      assert.equal(created.status, 201)
      sellerLink = created.json
      assert.equal(sellerLink.seller, 'vendedor1')
      assert.match(sellerLink.token, /^[A-Za-z0-9_-]{16}$/)

      const adminCreated = await call('/price-list/links', {
        method: 'POST',
        body: { label: 'Admin link', days: null },
        token: adminToken,
      })
      assert.equal(adminCreated.status, 201)
      assert.equal(adminCreated.json.expires_at, null)
      adminLink = adminCreated.json

      const sellerList = await call('/price-list/links', { token: sellerToken })
      assert.ok(sellerList.json.some((l) => l.id === sellerLink.id))
      assert.ok(
        !sellerList.json.some((l) => l.id === adminLink.id),
        'sellers never see admin links',
      )
      const seller2List = await call('/price-list/links', { token: seller2Token })
      assert.ok(
        !seller2List.json.some((l) => l.id === sellerLink.id),
        'sellers never see other sellers links',
      )

      assert.equal(
        (
          await call(`/price-list/links/${adminLink.id}/revoked`, {
            method: 'PATCH',
            body: { revoked: true },
            token: sellerToken,
          })
        ).status,
        404,
        'revoking another owners link reads as not found',
      )
      assert.equal(
        (
          await call(`/price-list/links/${sellerLink.id}`, {
            method: 'DELETE',
            token: sellerToken,
          })
        ).status,
        403,
      )

      const limitedToken = (await login('vendedor3', 'seller-pass')).token
      assert.equal(
        (
          await call('/price-list/links', {
            method: 'POST',
            body: { label: 'Uno mas', days: 7 },
            token: limitedToken,
          })
        ).status,
        429,
        '30 links a day per seller',
      )
    },
  )

  await t.test('public token reads, counting, and expiry', async () => {
    assert.equal((await call('/price-list/expired-token')).status, 404)
    assert.equal((await call('/price-list/no-such-token')).status, 404)
    assert.equal((await call('/price-list/%ZZ')).status, 404)

    const beforeCount = await eventCount()
    const read = await call(`/price-list/${sellerLink.token}?session=visitor-1`)
    assert.equal(read.status, 200)
    assert.equal(read.json.updated_on, '2026-01-01')
    assert.deepEqual(read.json.sectors, ['Audio'])
    assert.equal(read.json.items[0].name, 'Item A')
    await eventCountReaches(beforeCount + 1, 'a counted read records one price_list_view')

    const botBefore = await eventCount()
    await call(`/price-list/${sellerLink.token}?session=visitor-1`, { ua: BOT_UA })
    assert.equal(await eventCount(), botBefore, 'bots are never counted')

    const { DB, trips } = countingDb()
    const later = []
    const opened = await api.request(
      `/price-list/${sellerLink.token}?session=visitor-1`,
      { headers: { 'User-Agent': BROWSER_UA } },
      { DB },
      { waitUntil: (work) => later.push(work), passThroughOnException() {} },
    )
    assert.equal(opened.status, 200)
    assert.equal(later.length, 1, 'the visit is recorded after the response')
    await Promise.all(later)
    assert.equal(trips.n, 2, 'one batch before the response, one insert after it')

    const revoked = await call(`/price-list/links/${sellerLink.id}/revoked`, {
      method: 'PATCH',
      body: { revoked: true },
      token: sellerToken,
    })
    assert.equal(revoked.status, 200)
    assert.equal((await call(`/price-list/${sellerLink.token}`)).status, 404)
    const restored = await call(`/price-list/links/${sellerLink.id}/revoked`, {
      method: 'PATCH',
      body: { revoked: false },
      token: sellerToken,
    })
    assert.equal(restored.json.revoked_at, null)
    assert.equal((await call(`/price-list/${sellerLink.token}`)).status, 200)
  })

  await t.test('tracking mirrors track_site_event', async () => {
    const start = await eventCount()
    assert.equal(
      (await trackEvent({ kind: 'page_view', page: 'home', channel: 'google', session: 's1' }))
        .status,
      204,
    )
    await eventCountReaches(start + 1, 'a recorded page view lands after its 204')
    await trackEvent(
      { kind: 'page_view', page: 'home', channel: 'google', session: 's1' },
      { ua: BOT_UA },
    )
    await trackEvent({ kind: 'search', query: 'a', results: 1, session: 's1' })
    await trackEvent({ kind: 'product_view', productId: 999, session: 's1' })
    await trackEvent({ kind: 'price_item_view', itemId: 1, session: 's1' })
    await trackEvent({ kind: 'bogus', session: 's1' })
    assert.equal(
      await settledEventCount(),
      start + 1,
      'bots, short searches, unknown products and tokenless price views are dropped',
    )

    await trackEvent({
      kind: 'price_item_view',
      itemId: 1,
      session: 's1',
      token: sellerLink.token,
      source: 'price_list',
    })
    await eventCountReaches(start + 2, 'a linked price item view is recorded')
    const labelled = await db
      .prepare(
        "SELECT item_label, link_id FROM site_events WHERE kind = 'price_item_view' ORDER BY id DESC LIMIT 1",
      )
      .first()
    assert.equal(labelled.item_label, 'Item A · SPL-1')
    assert.equal(labelled.link_id, sellerLink.id)

    // Panel activity without a client link is not recorded.
    await trackEvent({ kind: 'page_view', page: 'home', session: 'panel' }, { token: adminToken })
    assert.equal(await settledEventCount(), start + 2)
  })

  await t.test('tracking reads batch into two trips and the hourly cap drops', async () => {
    const { DB, trips } = countingDb()
    const before = await eventCount()
    const later = []
    const res = await api.request(
      '/tracking/events',
      {
        method: 'POST',
        headers: { 'User-Agent': BROWSER_UA, 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'page_view', page: 'home', session: 'batch-1' }),
      },
      { DB },
      { waitUntil: (work) => later.push(work), passThroughOnException() {} },
    )
    assert.equal(res.status, 204)
    assert.equal(later.length, 1, 'the recording runs after the response')
    await Promise.all(later)
    assert.equal(trips.n, 2, 'one batch of reads, one insert')
    assert.equal(await eventCount(), before + 1)

    await db
      .prepare(
        `WITH RECURSIVE fill(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM fill WHERE x < 5000)
         INSERT INTO site_events (created_at, kind, results) SELECT ?, 'page_view', 424242 FROM fill`,
      )
      .bind(new Date().toISOString())
      .run()
    const capped = await eventCount()
    await trackEvent({ kind: 'page_view', page: 'home', session: 'over-cap' })
    assert.equal(await settledEventCount(), capped, 'at 5000 events in the hour, new ones drop')
    await db.prepare('DELETE FROM site_events WHERE results = 424242').run()
    await trackEvent({ kind: 'page_view', page: 'home', session: 'under-cap' })
    await eventCountReaches(capped - 5000 + 1, 'under the cap events record again')
  })

  await t.test('metrics endpoints enforce admin and seller scope', async () => {
    assert.equal((await call('/metrics/site', { token: sellerToken })).status, 403)
    assert.equal((await call('/metrics/site')).status, 403)
    const site = await call('/metrics/site?days=30', { token: adminToken })
    assert.equal(site.status, 200)
    assert.ok(site.json.totals.page_views >= 1)
    assert.ok(site.json.totals.price_item_views >= 1)
    const buenosAiresToday = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Argentina/Buenos_Aires',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())
    assert.equal(site.json.tracking_since, buenosAiresToday)

    const adminLinks = await call('/metrics/links?days=30', { token: adminToken })
    assert.ok(adminLinks.json.some((l) => l.link_id === sellerLink.id && l.opens >= 1))
    const sellerLinks = await call('/metrics/links?days=30', { token: sellerToken })
    assert.ok(sellerLinks.json.every((l) => l.link_id === sellerLink.id))
    assert.equal((await call('/metrics/links')).status, 401)
  })

  await t.test('web vitals roll up by bucket and stay admin-readable', async () => {
    const sample = {
      metric: 'lcp',
      value: 50,
      route: '/',
      release: 'test-release',
      renderer: 'react-dom',
      attribution: 'div#hero',
    }
    const vital = (body, opts = {}) =>
      call('/tracking/web-vitals', { method: 'POST', body, ...opts })
    assert.equal((await vital(sample)).status, 204)
    await vital(sample, { ua: BOT_UA })
    await vital({ ...sample, route: '/producto/SPL-1' })
    await vital({ ...sample, metric: 'bogus' })
    let row = await firstVitalRow()
    for (let i = 0; i < 100 && !(row?.samples >= 1); i++) {
      await setTimeout(20)
      row = await firstVitalRow()
    }
    assert.equal(row.samples, 1, 'bot and untemplated samples are dropped')
    assert.equal(JSON.parse(row.buckets)[0], 1)

    assert.equal((await call('/metrics/web-vitals', { token: sellerToken })).status, 403)
    const report = await call('/metrics/web-vitals?days=30', { token: adminToken })
    assert.equal(report.json.rows[0].p75, 100)
    assert.deepEqual(report.json.attribution, [
      { metric: 'lcp', attribution: 'div#hero', samples: 1 },
    ])
  })

  await t.test('web vital beacons upsert atomically, cap the day, sweep rarely', async () => {
    const today = buenosAiresDay(new Date())
    const sample = {
      metric: 'lcp',
      value: 50,
      route: '/',
      release: 'test-release',
      renderer: 'react-dom',
      attribution: 'div#hero',
    }
    const readRow = (route) =>
      db
        .prepare(
          'SELECT samples, buckets FROM web_vitals_daily WHERE day = ? AND route = ? AND metric = ?',
        )
        .bind(today, route, 'lcp')
        .first()
    const rowReaches = async (route, samples) => {
      let current = await readRow(route)
      for (let i = 0; i < 100 && !(current?.samples >= samples); i++) {
        await setTimeout(20)
        current = await readRow(route)
      }
      return current
    }

    // The conflict path increments the stored row in the same statement.
    await trackVital(sample)
    let row = await rowReaches('/', 2)
    assert.equal(row.samples, 2)
    assert.equal(JSON.parse(row.buckets)[0], 2)

    // A legacy row with a short bucket array still takes the increment.
    await db
      .prepare(
        `INSERT INTO web_vitals_daily (day, route, release, renderer, metric, attribution, samples, buckets)
         VALUES (?, '/legacy', 'r1', 'react-dom', 'lcp', '', 3, '[3]')`,
      )
      .bind(today)
      .run()
    await trackVital({
      metric: 'lcp',
      value: 5000,
      route: '/legacy',
      release: 'r1',
      renderer: 'react-dom',
      attribution: '',
    })
    row = await rowReaches('/legacy', 4)
    assert.equal(row.samples, 4)
    const legacy = JSON.parse(row.buckets)
    assert.equal(legacy[0], 3)
    assert.equal(legacy.length, 17, 'the histogram is padded to full length')
    assert.equal(legacy[12] ?? 0, 1, '5000 lands in bucket 13')

    // Retention sweeps when a new row starts, not on every beacon.
    const staleDay = buenosAiresDay(new Date(Date.now() - 400 * 86_400_000))
    await db
      .prepare(
        `INSERT INTO web_vitals_daily (day, route, release, renderer, metric, attribution, samples, buckets)
         VALUES (?, '/old', 'r1', 'react-dom', 'lcp', '', 5, '[5]')`,
      )
      .bind(staleDay)
      .run()
    const stale = () =>
      db.prepare("SELECT COUNT(*) AS n FROM web_vitals_daily WHERE route = '/old'").first()
    await trackVital(sample)
    await rowReaches('/', 3)
    assert.equal((await stale()).n, 1, 'an update does not sweep')
    await trackVital({ ...sample, route: '/nueva' })
    for (let i = 0; i < 100 && (await stale()).n > 0; i++) {
      await setTimeout(20)
    }
    assert.equal((await stale()).n, 0, 'the first sample of a new row sweeps')

    // The day cap is global: the beacon that reaches 20,000 lands, the next drops.
    const others = await db
      .prepare(
        "SELECT coalesce(sum(samples), 0) AS n FROM web_vitals_daily WHERE day = ? AND route <> '/cap'",
      )
      .bind(today)
      .first()
    const seeded = 19_999 - others.n
    await db
      .prepare(
        `INSERT INTO web_vitals_daily (day, route, release, renderer, metric, attribution, samples, buckets)
         VALUES (?, '/cap', 'r1', 'react-dom', 'lcp', '', ?, ?)`,
      )
      .bind(today, seeded, JSON.stringify([seeded, ...new Array(16).fill(0)]))
      .run()
    const cap = {
      metric: 'lcp',
      value: 50,
      route: '/cap',
      release: 'r1',
      renderer: 'react-dom',
      attribution: '',
    }
    await trackVital(cap)
    row = await rowReaches('/cap', seeded + 1)
    assert.equal(row.samples, seeded + 1)
    await trackVital(cap)
    await setTimeout(200)
    row = await readRow('/cap')
    assert.equal(row.samples, seeded + 1, 'a capped day drops the beacon entirely')
    assert.equal(JSON.parse(row.buckets)[0], seeded + 1)
  })

  await t.test('seller accounts are admin-managed like panel-users', async () => {
    assert.equal((await call('/sellers', { token: sellerToken })).status, 403)
    assert.equal(
      (
        await call('/sellers', {
          method: 'POST',
          body: { username: 'Bad Name' },
          token: adminToken,
        })
      ).status,
      400,
    )
    const created = await call('/sellers', {
      method: 'POST',
      body: { username: 'Nuevo1' },
      token: adminToken,
    })
    assert.equal(created.status, 201)
    assert.equal(created.json.seller.username, 'nuevo1')
    assert.equal(created.json.seller.disabled, false)
    assert.equal(
      (
        await call('/sellers', {
          method: 'POST',
          body: { username: 'nuevo1' },
          token: adminToken,
        })
      ).status,
      409,
    )

    const newToken = (await login('nuevo1', created.json.password)).token
    assert.ok(newToken)

    const reset = await call('/sellers/nuevo1/reset', {
      method: 'POST',
      body: {},
      token: adminToken,
    })
    assert.equal(reset.status, 200)
    assert.equal(
      (
        await call('/auth/login', {
          method: 'POST',
          body: { username: 'nuevo1', password: created.json.password },
        })
      ).status,
      401,
    )
    await login('nuevo1', reset.json.password)

    assert.equal(
      (await call('/sellers/nuevo1/disable', { method: 'POST', body: {}, token: adminToken }))
        .status,
      200,
    )
    assert.equal(
      (
        await call('/auth/login', {
          method: 'POST',
          body: { username: 'nuevo1', password: reset.json.password },
        })
      ).status,
      401,
    )
    assert.equal(
      (await call('/sellers/ghost/reset', { method: 'POST', body: {}, token: adminToken })).status,
      404,
    )
    assert.equal(
      (await call('/sellers/nuevo1/enable', { method: 'POST', body: {}, token: adminToken }))
        .status,
      200,
    )
    await login('nuevo1', reset.json.password)
  })

  await t.test(
    'disabled sellers keep working links (links judge expiry, not the seller ban)',
    async () => {
      const created = await call('/price-list/links', {
        method: 'POST',
        body: { label: 'X', days: 7 },
        token: seller2Token,
      })
      assert.equal(
        (
          await call(`/sellers/vendedor2/disable`, {
            method: 'POST',
            body: {},
            token: adminToken,
          })
        ).status,
        200,
      )
      assert.equal(
        (
          await call('/auth/login', {
            method: 'POST',
            body: { username: 'vendedor2', password: 'seller-pass' },
          })
        ).status,
        401,
      )
      assert.equal(
        (await call(`/price-list/${created.json.token}`)).status,
        200,
        'existing links stay active until expiry',
      )
      assert.equal(
        (await call('/auth/session', { token: seller2Token })).json.user,
        null,
        'the open session stops validating',
      )
    },
  )

  await t.test('publishing a new list invalidates outstanding links', async () => {
    const before = await call(`/price-list/${adminLink.token}`)
    assert.equal(before.status, 200)
    const items = [
      {
        sector: 'Audio',
        family: 'Beams',
        name: 'Item A',
        model: 'SPL-1',
        price: 110,
        price_per: '',
        pack_type: '',
        pack_qty: null,
        pack_area: null,
        is_new: true,
        image: '',
      },
      {
        sector: 'Video',
        family: 'Screens',
        name: 'Item C',
        model: '',
        price: null,
        price_per: '',
        pack_type: '',
        pack_qty: null,
        pack_area: null,
        is_new: false,
        image: '',
      },
    ]
    assert.equal(
      (
        await call('/price-list', {
          method: 'PUT',
          body: { items, updated_on: '2026-02-01', sectors: ['Audio', 'Video'] },
          token: sellerToken,
        })
      ).status,
      403,
    )
    const published = await call('/price-list', {
      method: 'PUT',
      body: { items, updated_on: '2026-02-01', sectors: ['Audio', 'Video'] },
      token: adminToken,
    })
    assert.deepEqual(published.json, { count: 2 })
    assert.equal(
      (await call(`/price-list/${adminLink.token}`)).status,
      404,
      'pre-publish links are invalidated',
    )
    assert.equal((await call(`/price-list/${sellerLink.token}`)).status, 404)

    const settings = await call('/price-list/settings', { token: adminToken })
    assert.deepEqual(settings.json, { updated_on: '2026-02-01', sectors: ['Audio', 'Video'] })
    const listed = await call('/price-list/items', { token: adminToken })
    assert.deepEqual(
      listed.json.map((i) => i.name),
      ['Item A', 'Item C'],
    )
  })

  await t.test('a full-size list publishes at once and keeps every field', async () => {
    const items = Array.from({ length: 2000 }, (_, i) => ({
      sector: 'Audio',
      family: 'Beams',
      name: `Item "${i}" ñ`,
      model: `M-${i}`,
      price: i % 2 ? 10.5 : null,
      price_per: 'pack',
      pack_type: 'Caja',
      pack_qty: 4,
      pack_area: 2.25,
      is_new: i % 2 === 1,
      image: 'https://example.com/a.webp',
    }))
    const published = await call('/price-list', {
      method: 'PUT',
      body: { items, updated_on: '2026-03-01', sectors: ['Audio'] },
      token: adminToken,
    })
    assert.deepEqual(published.json, { count: 2000 })
    const listed = await call('/price-list/items', { token: adminToken })
    assert.deepEqual(
      listed.json.map(({ id: _id, ...item }) => item),
      items,
    )
  })

  await t.test('deleting a link keeps its activity, unlinked', async () => {
    const link = await call('/price-list/links', {
      method: 'POST',
      body: { label: 'Borrar', days: 7 },
      token: adminToken,
    })
    const events = (await eventCount()) + 1
    await call(`/price-list/${link.json.token}?session=visitor-9`)
    await eventCountReaches(events)
    assert.equal(
      (await call(`/price-list/links/${link.json.id}`, { method: 'DELETE', token: adminToken }))
        .status,
      204,
    )
    assert.equal(await eventCount(), events)
    const metrics = await call('/metrics/links', { token: adminToken })
    assert.ok(!metrics.json.some((entry) => entry.link_id === link.json.id))
  })

  await t.test('media routes still behave alongside the API', async () => {
    assert.equal((await call('/media/product-images/products/M/a.webp')).status, 404)
    const write = await mf.dispatchFetch('http://api.test/media/product-images/products/M/a.webp', {
      method: 'PUT',
      body: 'x',
    })
    assert.equal(write.status, 401)
    const upload = (token) =>
      mf.dispatchFetch('http://api.test/media/product-images/products/M/a.webp', {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'image/webp',
          'Content-Length': '1',
        },
        body: 'x',
      })
    assert.equal((await upload(sellerToken)).status, 401, 'sellers cannot upload')
    assert.equal((await upload(adminToken)).status, 201, 'the panel session authorizes uploads')
    assert.equal((await call('/media/product-images/products/M/a.webp')).text, 'x')
  })

  await t.test('a Range request leaves the whole video in the edge cache', async () => {
    const bucket = await mf.getR2Bucket('MEDIA')
    const key = 'product-videos/site/hero/a.mp4'
    await bucket.put(key, '0123456789')
    const range = () => call(`/media/${key}`, { headers: { Range: 'bytes=2-5' } })
    assert.equal((await range()).text, '2345')
    await setTimeout(300)
    await bucket.delete(key)
    const cached = await range()
    assert.deepEqual([cached.status, cached.text], [206, '2345'])
    assert.equal(cached.headers.get('content-range'), 'bytes 2-5/10')
  })

  await t.test('visitors may reuse catalog reads, never errors or writes', async () => {
    for (const path of ['products', 'categories', 'site-settings']) {
      assert.match(await policy(`/catalog/${path}`), /max-age=60, stale-while-revalidate=86400/)
    }
    assert.equal(await policy('/catalog/products/nope'), null)
    assert.equal(await policy('/catalog/products', { method: 'POST', body: {} }), null)
  })

  await t.test('the product list is built in SQL, without technical_description', async () => {
    const res = await call('/catalog/products', { token: adminToken })
    assert.equal(res.status, 200)
    assert.ok(Array.isArray(res.json) && res.json.length >= 1)
    for (const product of res.json) {
      assert.deepEqual(Object.keys(product), [
        'id',
        'model',
        'description',
        'category_id',
        'images',
        'contents',
        'videos',
        'new',
        'created_at',
        'updated_at',
      ])
      assert.equal(typeof product.new, 'boolean')
      assert.ok(Array.isArray(product.images))
      assert.ok(Array.isArray(product.contents))
      assert.ok(Array.isArray(product.videos))
    }
    const spl2 = res.json.find((product) => product.model === 'SPL-2')
    assert.deepEqual([spl2.new, spl2.description, spl2.category_id], [true, 'Wash v2', 1])
  })

  await t.test('the catalog edge cache serves visitors and bypasses the panel', async () => {
    await db
      .prepare(
        `INSERT INTO products (model, description, images, contents, videos, new, created_at, updated_at, technical_description, category_id)
         VALUES ('EDGE-1', 'Edge', '[]', '[]', '[]', 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 'V1', NULL)`,
      )
      .run()
    const origin = { headers: { Origin: 'https://sanyilights.com.ar' } }
    const first = await call('/catalog/products/EDGE-1', origin)
    assert.deepEqual(first.json, { technical_description: 'V1' })
    assert.equal(first.headers.get('access-control-allow-origin'), 'https://sanyilights.com.ar')
    await setTimeout(300)
    await db
      .prepare("UPDATE products SET technical_description = 'V2' WHERE model = 'EDGE-1'")
      .run()
    const cached = await call('/catalog/products/EDGE-1', origin)
    assert.deepEqual(
      cached.json,
      { technical_description: 'V1' },
      'anonymous reads reuse the edge cache',
    )
    assert.equal(cached.headers.get('access-control-allow-origin'), 'https://sanyilights.com.ar')
    assert.deepEqual(
      (await call('/catalog/products/EDGE-1', { token: adminToken })).json,
      { technical_description: 'V2' },
      'Authorization bypasses it',
    )
    assert.deepEqual(
      (await call('/catalog/products/EDGE-1', { headers: { 'Cache-Control': 'no-cache' } })).json,
      { technical_description: 'V2' },
      'a no-cache request bypasses it',
    )
    assert.deepEqual(
      (await call('/catalog/products/EDGE-1')).json,
      { technical_description: 'V1' },
      'bypassed reads do not overwrite the cache',
    )
  })

  await t.test('catalog writes purge the cached anonymous reads', async () => {
    const created = await call('/catalog/products', {
      method: 'POST',
      token: adminToken,
      body: {
        model: 'PURGE-1',
        description: 'Purge me',
        category_id: null,
        images: [],
        contents: [],
        videos: [],
        new: false,
      },
    })
    assert.equal(created.status, 201)
    const listed = async () =>
      (await call('/catalog/products')).json.find((product) => product.model.startsWith('PURGE-'))
    const detail = (model) => call(`/catalog/products/${model}`)

    assert.equal((await listed())?.description, 'Purge me')
    assert.deepEqual((await detail('PURGE-1')).json, { technical_description: null })

    const patched = await call(`/catalog/products/${created.json.id}`, {
      method: 'PATCH',
      token: adminToken,
      body: { description: 'Purged v2', technical_description: 'New specs' },
    })
    assert.equal(patched.status, 200)
    assert.equal((await listed())?.description, 'Purged v2', 'the list purge beats the cache')
    assert.deepEqual(
      (await detail('PURGE-1')).json,
      { technical_description: 'New specs' },
      'the detail purge beats the cache',
    )

    const renamed = await call(`/catalog/products/${created.json.id}`, {
      method: 'PATCH',
      token: adminToken,
      body: { model: 'PURGE-2' },
    })
    assert.equal(renamed.status, 200)
    assert.equal((await detail('PURGE-1')).status, 404, 'the old model detail is purged')
    assert.deepEqual((await detail('PURGE-2')).json, { technical_description: 'New specs' })

    assert.equal(
      (await call(`/catalog/products/${created.json.id}`, { method: 'DELETE', token: adminToken }))
        .status,
      204,
    )
    assert.equal((await detail('PURGE-2')).status, 404, 'the deleted detail is purged')
    assert.equal(await listed(), undefined, 'the deleted product leaves the anonymous list')

    await call('/catalog/categories')
    const category = await call('/catalog/categories', {
      method: 'POST',
      token: adminToken,
      body: { name: 'PurgeCat' },
    })
    assert.equal(category.status, 201)
    const names = async () => (await call('/catalog/categories')).json.map((row) => row.name)
    assert.ok((await names()).includes('PurgeCat'), 'the categories purge beats the cache')
    assert.equal(
      (
        await call(`/catalog/categories/${category.json.id}`, {
          method: 'DELETE',
          token: adminToken,
        })
      ).status,
      204,
    )
    assert.ok(!(await names()).includes('PurgeCat'))

    await call('/catalog/site-settings')
    assert.equal(
      (
        await call('/site-sections/clients_visible', {
          method: 'PUT',
          token: adminToken,
          body: { value: false },
        })
      ).status,
      200,
    )
    const settings = (await call('/catalog/site-settings')).json
    assert.equal(
      settings.find((row) => row.key === 'clients_visible')?.value,
      false,
      'the site-settings purge beats the cache',
    )
  })

  await t.test('catalog errors are not cached and an empty catalog lists []', async () => {
    assert.equal((await call('/catalog/products/GHOST-1')).status, 404)
    await db
      .prepare(
        `INSERT INTO products (model, description, images, contents, videos, new, created_at, updated_at, technical_description, category_id)
         VALUES ('GHOST-1', 'Ghost', '[]', '[]', '[]', 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z', 'Ghost specs', NULL)`,
      )
      .run()
    const ghost = await call('/catalog/products/GHOST-1')
    assert.equal(ghost.status, 200)
    assert.deepEqual(ghost.json, { technical_description: 'Ghost specs' })

    await db.prepare('DELETE FROM products').run()
    const empty = await call('/catalog/products', { token: adminToken })
    assert.equal(empty.status, 200)
    assert.deepEqual(empty.json, [])
  })
})
