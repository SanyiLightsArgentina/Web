// Confirms the budget manifest count against a cold Chromium trace.
//
// Usage (local production build against the mock):
//   VITE_PUBLIC_SUPABASE_URL=http://127.0.0.1:8091 \
//     VITE_PUBLIC_SUPABASE_ANON_KEY=mock-anon-key bun run build
//   node scripts/perf/budgets-trace.mjs
//
// The script starts `dev:mock` on PERF_MOCK_PORT (default 8091) and serves
// dist/ with `vite preview`, then waits for each route's real content before
// comparing. The build must target that mock. Set PERF_MOCK_PORT to another
// port if 8091 is busy. With PERF_BASE_URL it uses that server instead and
// skips the local mock; pass PERF_PRICE_LIST_TOKEN to include the price list.
//
// Each route gets a fresh context with the HTTP cache disabled; the browser's
// decoded resource bytes are compared with the manifest's raw bytes. The
// budget's Brotli sizes come from those same files. This is a local
// verification, not part of CI.
import { spawn } from 'node:child_process'
import net from 'node:net'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { attachPlaywrightStorageGuard } from '../dev-mock/storage-proxy.mjs'
import { JS, buildByteReport } from './manifest-report.mjs'

const ROOT = process.cwd()
const VIEWPORT = { width: 1366, height: 900 }
const TIMEOUT_MS = 60_000
const READY_TIMEOUT_MS = 30_000
const ASSET_TIMEOUT_MS = 10_000
const CSS = /\.css$/i
const MOCK_PORT = Number(process.env.PERF_MOCK_PORT) || 8091

const stops = new Set()
process.on('exit', () => {
  for (const stop of stops) {
    stop()
  }
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    for (const stop of stops) {
      stop()
    }
    process.exit(0)
  })
}

const sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

function background(args, env = {}) {
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...env },
  })
  let output = ''
  const collect = (chunk) => {
    output += chunk.toString()
  }
  child.stdout.on('data', collect)
  child.stderr.on('data', collect)
  let exited = false
  child.once('exit', () => {
    exited = true
  })
  const stop = () => {
    stops.delete(stop)
    try {
      if (child.pid) {
        process.kill(-child.pid, 'SIGTERM')
      }
    } catch {
      // Already gone.
    }
  }
  stops.add(stop)
  return { output: () => output, exited: () => exited, stop }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

async function waitForHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let lastError
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.ok) {
        return
      }
      lastError = new Error(`HTTP ${response.status}`)
    } catch (error) {
      lastError = error
    }
    await sleep(250)
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError?.message ?? 'no response'}`)
}

async function startPreview() {
  const port = Number(process.env.PERF_TRACE_PORT) || (await freePort())
  const proc = background([
    join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'),
    'preview',
    '--port',
    String(port),
    '--strictPort',
  ])
  try {
    await waitForHttp(`http://127.0.0.1:${port}/`, 30_000)
  } catch (error) {
    proc.stop()
    throw new Error(`${error.message}\n${proc.output()}`, { cause: error })
  }
  return { baseUrl: `http://127.0.0.1:${port}`, stop: proc.stop }
}

async function startMock() {
  const proc = background([join(ROOT, 'scripts', 'dev-mock', 'server.mjs')], {
    DEV_MOCK_PORT: String(MOCK_PORT),
    DEV_MOCK_STORAGE: process.env.DEV_MOCK_STORAGE ?? 'stub',
  })
  const ready = new RegExp(`Supabase mock on http://127\\.0\\.0\\.1:${MOCK_PORT}`)
  const deadline = Date.now() + 120_000
  while (Date.now() < deadline) {
    if (proc.exited()) {
      throw new Error(
        `dev:mock exited before it was ready. Stop any mock already running for this checkout ` +
          `or set PERF_MOCK_PORT to a free port.\n${proc.output()}`,
      )
    }
    const match = /\/lista\/([A-Za-z0-9_-]+)/.exec(proc.output())
    if (ready.test(proc.output()) && match) {
      return { token: match[1], stop: proc.stop }
    }
    await sleep(200)
  }
  proc.stop()
  throw new Error(`Timed out starting dev:mock on port ${MOCK_PORT}.\n${proc.output()}`)
}

function routesFor(model, token) {
  const routes = new Map([
    ['/', { path: '/', content: 'h1' }],
    ['/productos', { path: '/productos', content: 'a[href^="/producto/"]' }],
    [
      '/producto/:model',
      {
        path: `/producto/${encodeURIComponent(model)}`,
        content: 'a:has-text("Volver a Productos")',
      },
    ],
  ])
  if (token) {
    routes.set('/lista/:token', { path: `/lista/${token}`, content: '#lista h2' })
  }
  return routes
}

async function discoverModel(browser, baseUrl) {
  const context = await browser.newContext({ viewport: VIEWPORT })
  await attachPlaywrightStorageGuard(context, {
    mode: process.env.DEV_MOCK_STORAGE ?? 'stub',
  })
  try {
    const page = await context.newPage()
    await page.goto(new URL('/productos', baseUrl).href, {
      waitUntil: 'domcontentloaded',
      timeout: TIMEOUT_MS,
    })
    const link = page.locator('a[href^="/producto/"]').first()
    await link.waitFor({ state: 'visible', timeout: READY_TIMEOUT_MS })
    const href = await link.getAttribute('href')
    const model = href?.replace(/^\/producto\//, '')
    if (!model) {
      throw new Error('Could not find a product link on /productos.')
    }
    return decodeURIComponent(model)
  } finally {
    await context.close()
  }
}

const kB = (bytes) => `${(bytes / 1000).toFixed(1)} kB`

async function waitForRequestsToSettle(tracked, { quietMs = 500, timeoutMs = 5000 } = {}) {
  let lastSize = tracked.size
  let lastChange = Date.now()
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const pending = [...tracked.values()].some((entry) => !entry.finished && !entry.failed)
    if (tracked.size !== lastSize) {
      lastSize = tracked.size
      lastChange = Date.now()
    } else if (!pending && Date.now() - lastChange >= quietMs) {
      return
    }
    await sleep(100)
  }
}

async function traceRoute(browser, baseUrl, { path, content }, expected) {
  const context = await browser.newContext({ viewport: VIEWPORT })
  await attachPlaywrightStorageGuard(context, {
    mode: process.env.DEV_MOCK_STORAGE ?? 'stub',
  })
  try {
    const page = await context.newPage()
    const tracked = new Map()
    const track = (url) => {
      if (!tracked.has(url)) {
        tracked.set(url, { finished: false, failed: false })
      }
    }
    page.on('request', (request) => {
      const type = request.resourceType()
      if (type === 'script' || type === 'stylesheet') {
        track(request.url())
      }
    })
    page.on('requestfinished', (request) => {
      const entry = tracked.get(request.url())
      if (entry) {
        entry.finished = true
      }
    })
    page.on('requestfailed', (request) => {
      const entry = tracked.get(request.url())
      if (entry) {
        entry.failed = true
      }
    })
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })

    await page.goto(new URL(path, baseUrl).href, {
      waitUntil: 'load',
      timeout: TIMEOUT_MS,
    })
    try {
      await page.locator(content).first().waitFor({ state: 'visible', timeout: READY_TIMEOUT_MS })
    } catch (error) {
      throw new Error(
        `Timed out waiting for ${content} on ${path}. Build dist/ against the mock at ` +
          `http://127.0.0.1:${MOCK_PORT} (or pass PERF_BASE_URL with a working backend).\n` +
          error.message,
        { cause: error },
      )
    }
    await page
      .waitForFunction(
        (names) => {
          const loaded = new Set(
            performance
              .getEntriesByType('resource')
              .map((entry) => {
                try {
                  return new URL(entry.name).pathname.split('/').pop()
                } catch {
                  return ''
                }
              })
              .filter(Boolean),
          )
          return names.every((name) => loaded.has(name))
        },
        [...expected.names],
        { timeout: ASSET_TIMEOUT_MS },
      )
      .catch(() => {})
    await waitForRequestsToSettle(tracked)
    const requestedNames = new Set(
      [...tracked.keys()].flatMap((url) => {
        try {
          const path = new URL(url).pathname
          if (!path.startsWith('/assets/') || (!JS.test(path) && !CSS.test(path))) {
            return []
          }
          return [path.split('/').pop()]
        } catch {
          return []
        }
      }),
    )

    const resources = (
      await page.evaluate(() =>
        performance
          .getEntriesByType('resource')
          .map((entry) => {
            try {
              const url = new URL(entry.name)
              return { path: url.pathname, bytes: entry.decodedBodySize }
            } catch {
              return null
            }
          })
          .filter(Boolean),
      )
    ).filter(
      (entry) => entry.path.startsWith('/assets/') && (JS.test(entry.path) || CSS.test(entry.path)),
    )
    const missing = [...expected.names].filter((name) => !requestedNames.has(name))
    const extra = [...requestedNames].filter((name) => !expected.names.has(name))
    const browserBytes = resources
      .filter((entry) => expected.names.has(entry.path.split('/').pop()))
      .reduce((sum, entry) => sum + entry.bytes, 0)
    return {
      missing,
      extra,
      manifestBytes: expected.rawBytes,
      browserBytes,
    }
  } finally {
    await context.close()
  }
}

async function main() {
  const distDir = join(ROOT, 'dist')
  const report = buildByteReport({ compression: false })
  const expected = report.routes.map((route) => ({
    route: route.route,
    names: new Set(
      [...route.totalColdEntryJs.files, ...route.firstViewCss.files].map((file) =>
        file.split('/').pop(),
      ),
    ),
    rawBytes: route.totalColdEntryJs.raw + route.firstViewCss.raw,
  }))
  const local = process.env.PERF_BASE_URL ? null : await startPreview()
  const mock =
    process.env.PERF_BASE_URL || process.env.PERF_PRICE_LIST_TOKEN ? null : await startMock()
  const baseUrl = process.env.PERF_BASE_URL || local.baseUrl
  const token = process.env.PERF_PRICE_LIST_TOKEN || mock?.token || null
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })

  let failed = false
  try {
    const model = process.env.PERF_PRODUCT_MODEL || (await discoverModel(browser, baseUrl))
    const paths = routesFor(model, token)
    const traced = expected.filter((route) => paths.has(route.route))

    console.log(`Manifest: ${join(distDir, '.vite', 'manifest.json')}`)
    console.log(`Base URL: ${baseUrl} (cold context, HTTP cache disabled)`)
    if (mock) {
      console.log(`Mock: http://127.0.0.1:${MOCK_PORT} · product ${model}`)
    }
    if (!token) {
      console.log('Skipped /lista/:token: set PERF_PRICE_LIST_TOKEN to trace it.')
    }
    console.log('')
    console.log(
      [
        'route'.padEnd(20),
        'assets'.padStart(8),
        'manifest raw'.padStart(14),
        'browser raw'.padStart(14),
        'result'.padStart(10),
      ].join(''),
    )
    for (const expectedRoute of traced) {
      const result = await traceRoute(
        browser,
        baseUrl,
        paths.get(expectedRoute.route),
        expectedRoute,
      )
      const matches =
        result.missing.length === 0 &&
        result.extra.length === 0 &&
        result.manifestBytes === result.browserBytes
      if (!matches) {
        failed = true
      }
      console.log(
        [
          expectedRoute.route.padEnd(20),
          String(expectedRoute.names.size).padStart(8),
          kB(result.manifestBytes).padStart(14),
          kB(result.browserBytes).padStart(14),
          (matches ? 'match' : 'MISMATCH').padStart(10),
        ].join(''),
      )
      if (result.missing.length > 0) {
        console.log(`  missing in browser: ${result.missing.join(', ')}`)
      }
      if (result.extra.length > 0) {
        console.log(`  extra in browser: ${result.extra.join(', ')}`)
      }
    }
    console.log('')
    console.log(
      failed
        ? 'Byte count mismatch; see the rows above.'
        : 'Browser decoded bytes equal the manifest raw bytes; budgets Brotli those files.',
    )
  } finally {
    await browser.close()
    local?.stop()
    mock?.stop()
  }
  if (failed) {
    process.exit(1)
  }
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
