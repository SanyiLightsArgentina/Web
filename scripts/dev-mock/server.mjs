// Runs the whole site locally without touching production: the real Worker (apps/api) on a
// local workerd with its own throwaway D1 and R2. `bun run dev:mock` starts it and Vite.
//
// - Ports: 8081 (Worker) and 8080 (Vite), or free ones when those are taken; set
//   DEV_MOCK_PORT / DEV_MOCK_VITE_PORT to pin them. The running instance writes its pid
//   and URLs to .dev-mock.json at the repo root; `bun run dev:mock --stop` stops only
//   this checkout's instance.
//
// - Login: `admin` (/admin) and `vendedor` (/vendedores), both with password `mock`.
// - The catalog and site settings are copied from the production Worker's public reads at
//   startup; prices, links and web vitals are samples. Every write stays in the local
//   database and is gone when the mock stops.
// - Media uploaded here is served from the local R2; any other file redirects to the
//   production Worker, whose media is public and immutable.
import http from 'node:http'
import net from 'node:net'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { hashPassword } from '../../apps/api/src/auth.js'
import { startWorker } from '../../apps/api/src/local-worker.mjs'
import { SAMPLE_ITEMS, SAMPLE_LINKS } from './fixtures.mjs'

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
// localhost, not 127.0.0.1: the Worker's CORS rules only know the former.
const ORIGIN = `http://localhost:${PORT}`
const PRODUCTION = 'https://sanyi-api.husseymarcos.workers.dev'
const DAY = 86_400_000

const { mf, db } = await startWorker()

const cell = (value) =>
  value !== null && typeof value === 'object'
    ? JSON.stringify(value)
    : typeof value === 'boolean'
      ? Number(value)
      : (value ?? null)

/** Inserts rows of one shape; objects and arrays are stored as JSON text. */
async function insert(table, rows) {
  if (!rows.length) {
    return
  }
  const columns = Object.keys(rows[0])
  const statement = db.prepare(
    `INSERT INTO ${table} (${columns.map((name) => `"${name}"`).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
  )
  await db.batch(rows.map((row) => statement.bind(...columns.map((name) => cell(row[name])))))
}

/** A public production read, with its media URLs pointing at this mock. */
async function productionRead(route) {
  const response = await fetch(`${PRODUCTION}${route}`)
  if (!response.ok) {
    throw new Error(`Production answered ${response.status} for ${route}.`)
  }
  return JSON.parse((await response.text()).replaceAll(PRODUCTION, ORIGIN))
}

async function seedCatalog(now) {
  const [categories, products, settings] = await Promise.all(
    ['/catalog/categories', '/catalog/products', '/catalog/site-settings'].map(productionRead),
  )
  await insert('categories', categories)
  await insert(
    'products',
    products.map((product) => ({
      id: product.id,
      model: product.model,
      description: product.description,
      images: product.images,
      contents: product.contents,
      videos: product.videos,
      new: product.new,
      created_at: product.created_at,
      updated_at: product.updated_at,
      technical_description: product.technical_description,
      category_id: product.category_id,
    })),
  )
  await insert(
    'site_settings',
    settings.map(({ key, value }) => ({ key, value: JSON.stringify(value), updated_at: now })),
  )
}

/** Panel accounts, prices and links; returns the token of a link that opens. */
async function seedPriceList(now) {
  const accounts = [
    { username: 'admin', role: 'admin' },
    { username: 'vendedor', role: 'seller' },
  ].map((account) => ({ ...account, id: crypto.randomUUID() }))
  const passwordHash = await hashPassword('mock')
  await insert(
    'users',
    accounts.map((account) => ({ ...account, password_hash: passwordHash, created_at: now })),
  )
  await insert(
    'price_list_items',
    SAMPLE_ITEMS.map(
      (
        [sector, family, name, model, pricePer, packType, packQty, packArea, price, isNew, photo],
        sort,
      ) => ({
        sort,
        sector,
        family,
        name,
        model,
        price,
        is_new: isNew,
        image: `${ORIGIN}/media/product-images/price-list/${photo}`,
        updated_at: now,
        price_per: pricePer,
        pack_type: packType,
        pack_qty: packQty,
        pack_area: packArea,
      }),
    ),
  )
  await insert('price_list_settings', [
    {
      id: 1,
      updated_on: now.slice(0, 10),
      sectors: [...new Set(SAMPLE_ITEMS.map(([sector]) => sector))],
    },
  ])
  const links = SAMPLE_LINKS.map(({ label, days, lasts, revoked, seller }) => {
    const created = Date.now() - days * DAY
    return {
      id: crypto.randomUUID(),
      token: crypto.randomBytes(16).toString('hex'),
      label,
      created_at: new Date(created).toISOString(),
      expires_at: lasts ? new Date(created + lasts * DAY).toISOString() : null,
      revoked_at: revoked ? now : null,
      invalidated: false,
      created_by: accounts.find(({ username }) => username === seller)?.id ?? null,
      seller,
    }
  })
  await insert('price_list_links', links)
  return links.find((link) => !link.revoked_at && (!link.expires_at || link.expires_at > now)).token
}

/** A few field samples through the real endpoint, so the admin card has a p75 table. */
async function seedVitals() {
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
        await mf.dispatchFetch(`${ORIGIN}/tracking/web-vitals`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 Chrome/140' },
          body: JSON.stringify({
            metric,
            value,
            route,
            release: 'dev',
            renderer: 'react-dom',
            attribution: attribution[metric],
          }),
        })
      }
    }
  }
}

const now = new Date().toISOString()
await seedCatalog(now)
const token = await seedPriceList(now)
await seedVitals()

async function handle(req, res) {
  const chunks = []
  for await (const chunk of req) {
    chunks.push(chunk)
  }
  const { host: _host, connection: _connection, ...headers } = req.headers
  const response = await mf.dispatchFetch(`${ORIGIN}${req.url}`, {
    method: req.method,
    headers,
    body: chunks.length ? Buffer.concat(chunks) : undefined,
  })
  const isRead = req.method === 'GET' || req.method === 'HEAD'
  if (response.status === 404 && isRead && req.url.startsWith('/media/')) {
    res.writeHead(302, { Location: `${PRODUCTION}${req.url}`, 'Access-Control-Allow-Origin': '*' })
    res.end()
    return
  }
  const body = Buffer.from(await response.arrayBuffer())
  const responseHeaders = Object.fromEntries(response.headers)
  // dispatchFetch already decoded the body.
  delete responseHeaders['content-encoding']
  delete responseHeaders['transfer-encoding']
  if (req.method !== 'HEAD' && !(response.status === 204 || response.status === 304)) {
    responseHeaders['content-length'] = String(body.length)
  }
  res.writeHead(response.status, responseHeaders)
  res.end(body)
}

const server = http.createServer((req, res) => {
  void (async () => {
    try {
      await handle(req, res)
    } catch (error) {
      console.error('[dev-mock]', error)
      if (!res.headersSent) {
        res.writeHead(500)
      }
      res.end()
    }
  })()
})

server.listen(PORT, 'localhost', () => {
  console.log(`Local Worker on ${ORIGIN} · ${SAMPLE_ITEMS.length} sample prices`)
  console.log(`Admin: http://localhost:${VITE_PORT}/admin (admin / mock)`)
  console.log(`Seller: http://localhost:${VITE_PORT}/vendedores (vendedor / mock)`)
  const priceList = `http://localhost:${VITE_PORT}/lista/${token}`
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
      VITE_MEDIA_ORIGIN: ORIGIN,
    }
    // Its own process group, so stopping the mock also stops Vite and nothing is left
    // holding the port.
    const vite = spawn(
      'npx',
      ['vite', '--mode', 'mock', '--port', String(VITE_PORT), '--strictPort'],
      { cwd: path.join(ROOT, 'apps/web'), stdio: 'inherit', env, detached: true },
    )
    // On exit, not on a signal: Miniflare handles SIGINT and SIGTERM itself and exits first.
    process.on('exit', () => {
      try {
        if (vite.pid) {
          process.kill(-vite.pid, 'SIGTERM')
        }
      } catch {
        // Vite already exited.
      }
    })
    process.on('SIGINT', () => process.exit(0))
    process.on('SIGTERM', () => process.exit(0))
    vite.on('exit', (code, signal) => process.exit(signal ? 1 : (code ?? 0)))
    vite.on('error', (error) => {
      console.error('[dev-mock] could not start Vite:', error.message)
      process.exit(1)
    })
  }
})
