// The frontend's Cloudflare Backend (apps/web/src/lib/cloudflare-backend.ts, #104)
// against the real Worker: both halves of the HTTP contract in one test.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { build } from 'esbuild'
import { hashPassword } from './auth.js'
import { startWorker } from './local-worker.mjs'

const ORIGIN = 'http://api.test'
const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36'

let mf
let db
let adapter

/** Browsers send Content-Length for a File, which R2 requires; dispatchFetch does not. */
async function fetchImpl(url, { body, headers, ...init } = {}) {
  const sent = { 'User-Agent': USER_AGENT, ...headers }
  let content = body
  if (typeof body?.arrayBuffer === 'function') {
    content = await body.arrayBuffer()
    sent['Content-Length'] = String(content.byteLength)
  }
  return mf.dispatchFetch(url, { ...init, body: content, headers: sent })
}

/** One browser: its own token storage, visitor and price-link memory. */
function browser() {
  const stored = new Map()
  const storage = {
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, value),
    removeItem: (key) => stored.delete(key),
  }
  const session = adapter.createMemoryTrackingSession({ visitorId: 'visitor-1' })
  return adapter.createCloudflareBackend(ORIGIN, { session, storage, fetchImpl })
}

before(async () => {
  ;({ mf, db } = await startWorker())
  const bundle = await build({
    stdin: {
      contents: `export { createCloudflareBackend } from '@/lib/cloudflare-backend'
        export { createMemoryTrackingSession } from '@/lib/site-metrics'`,
      resolveDir: new URL('../../web/src', import.meta.url).pathname,
    },
    alias: { '@': new URL('../../web/src', import.meta.url).pathname },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    define: { 'import.meta.env': '{}' },
    write: false,
  })
  adapter = await import(
    `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`
  )
  await db
    .prepare(
      'INSERT INTO users (id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
    )
    .bind('admin-1', 'admin', await hashPassword('admin-pass'), 'admin', '2026-01-01T00:00:00.000Z')
    .run()
})

after(async () => {
  await mf?.dispose()
})

const item = {
  sector: 'Audio',
  family: 'Beams',
  name: 'Item A',
  model: 'SPL-1',
  price: 100.5,
  price_per: 'pack',
  pack_type: 'Caja',
  pack_qty: 2,
  pack_area: null,
  is_new: false,
  image: '',
}

void test('Cloudflare Backend over the real Worker (#104)', async (t) => {
  const admin = browser()

  await t.test('signs in, restores and ends the session', async () => {
    await assert.rejects(admin.auth.authenticate('admin', 'nope'), /Credenciales incorrectas/)
    assert.equal(await admin.auth.getSession(), null)
    const user = { id: 'admin-1', username: 'admin', role: 'admin' }
    assert.deepEqual(await admin.auth.authenticate(' Admin ', 'admin-pass'), user)
    assert.deepEqual(await admin.auth.getSession(), user)

    const other = browser()
    await other.auth.authenticate('admin', 'admin-pass')
    const seen = []
    other.auth.observe((next) => seen.push(next))
    await other.auth.signOut()
    assert.deepEqual(seen, [null])
    assert.equal(await other.auth.getSession(), null)
  })

  await t.test('catalog and site sections round-trip', async () => {
    const category = await admin.writes.insertCategory('Beams')
    assert.equal((await admin.writes.updateCategory(category.id, 'Beam')).name, 'Beam')
    const product = await admin.writes.insertProduct({
      model: 'SPL 1/2',
      description: 'Beam',
      technical_description: 'Specs',
      category_id: category.id,
      images: [],
      contents: [],
      videos: [],
      new: true,
    })
    await assert.rejects(
      admin.writes.insertProduct({ ...product, id: undefined }),
      /No se pudo agregar el producto: Ya existe/,
    )
    const updated = await admin.writes.updateProduct(product.id, { ...product, description: 'B2' })
    assert.equal(updated.description, 'B2')
    assert.equal((await admin.catalog.loadProducts())[0].model, 'SPL 1/2')
    assert.deepEqual(await admin.catalog.loadProductDetail('SPL 1/2'), {
      technical_description: 'Specs',
    })
    assert.equal(await admin.catalog.loadProductDetail('nope'), null)
    await assert.rejects(admin.writes.deleteCategory(category.id), /tiene productos/)

    await admin.siteSections.save({ key: 'clients_visible', value: false })
    await admin.siteSections.save({ key: 'category_order', value: [category.id] })
    const settings = await admin.catalog.loadSiteSettings()
    assert.equal(settings.clients_visible, false)
    assert.deepEqual(settings.category_order.map(Number), [category.id])
  })

  await t.test('media uploads with the panel session and retires what nothing uses', async () => {
    const target = { kind: 'product-video', model: 'A' }
    const bucket = await mf.getR2Bucket('MEDIA')
    const upload = admin.media.start()
    const url = await upload.upload(new File(['mp4'], 'clip.mp4', { type: 'video/mp4' }), target)
    const key = decodeURIComponent(new URL(url).pathname.replace('/media/', ''))
    assert.equal((await bucket.head(key)).httpMetadata.contentType, 'video/mp4')
    assert.equal(await (await mf.dispatchFetch(url)).text(), 'mp4')
    await upload.discard()
    assert.equal(await bucket.head(key), null)
    await assert.rejects(
      browser()
        .media.start()
        .upload(new File(['x'], 'x.mp4', { type: 'video/mp4' }), target),
      /401/,
    )
  })

  await t.test('price list, links and their metrics', async () => {
    assert.equal(await admin.priceList.replaceAll([item], '2026-02-01', ['Audio']), 1)
    await admin.priceList.addItem({ ...item, name: 'Item B', sort: 2 })
    const [first, second] = await admin.priceList.loadItems()
    assert.deepEqual(first, { id: first.id, ...item })
    await admin.priceList.saveItem({ ...second, price: null })
    assert.equal((await admin.priceList.loadItems())[1].price, null)
    await admin.priceList.deleteItem(second.id)
    assert.deepEqual(await admin.priceList.loadSettings(), {
      updated_on: '2026-02-01',
      sectors: ['Audio'],
    })

    const link = await admin.priceList.createLink('Cliente', null)
    const client = browser()
    const opened = await client.priceList.loadByToken(link.token)
    assert.deepEqual(opened.items, [first])
    await client.metrics.track({ kind: 'whatsapp_click' })
    await client.metrics.track({ kind: 'search', query: '  BEAM ', results: 3 })
    // The visit and the tracked events are recorded after their responses.
    let [stats] = await admin.metrics.loadLinks(30)
    for (let i = 0; i < 100 && !(stats?.opens && stats?.whatsapp_clicks); i++) {
      await setTimeout(20)
      ;[stats] = await admin.metrics.loadLinks(30)
    }
    assert.equal(stats.link_id, link.id)
    assert.deepEqual([stats.opens, stats.whatsapp_clicks], [1, 1])
    let site = await admin.metrics.load(30)
    for (let i = 0; i < 100 && site.top_searches[0]?.query !== 'beam'; i++) {
      await setTimeout(20)
      site = await admin.metrics.load(30)
    }
    assert.deepEqual(site.top_searches, [{ query: 'beam', count: 1, results: 3 }])

    await admin.priceList.setLinkRevoked(link.id, true)
    assert.equal(await client.priceList.loadByToken(link.token), null)
    assert.ok((await admin.priceList.loadLinks())[0].revoked_at)
    await admin.priceList.deleteLink(link.id)
    assert.deepEqual(await admin.priceList.loadLinks(), [])
  })

  await t.test('web vitals reach the panel report', async () => {
    await browser().metrics.recordWebVital({
      metric: 'lcp',
      value: 900,
      route: '/',
      release: 'r1',
      renderer: 'react-dom',
      attribution: '',
    })
    let report = await admin.metrics.loadWebVitals(30)
    for (let i = 0; i < 100 && report.rows[0]?.p75 !== 1000; i++) {
      await setTimeout(20)
      report = await admin.metrics.loadWebVitals(30)
    }
    assert.equal(report.rows[0].p75, 1000)
  })

  await t.test('sellers: accounts, own links, and a disabled one leaves the panel', async () => {
    const { seller, password } = await admin.sellers.create('Vendedor1')
    assert.equal(seller.username, 'vendedor1')
    await assert.rejects(admin.sellers.create('vendedor1'), /Ya existe una cuenta/)
    const reset = await admin.sellers.resetPassword('vendedor1')
    const panel = browser()
    await assert.rejects(panel.auth.authenticate('vendedor1', password), /Credenciales/)
    await panel.auth.authenticate('vendedor1', reset)
    await admin.priceList.createLink('Del admin', 7)
    const own = await panel.priceList.createLink('Propio', 7)
    assert.deepEqual(
      (await panel.priceList.loadLinks()).map(({ id }) => id),
      [own.id],
    )

    const seen = []
    panel.auth.observe((next) => seen.push(next))
    await admin.sellers.setDisabled('vendedor1', true)
    assert.equal((await admin.sellers.list())[0].disabled, true)
    await assert.rejects(panel.priceList.loadLinks())
    assert.deepEqual(seen, [null], 'the open panel returns to its login')
    assert.ok(await browser().priceList.loadByToken(own.token), 'their links keep working')
  })
})
