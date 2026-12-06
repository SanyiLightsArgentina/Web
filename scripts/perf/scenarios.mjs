// Playwright scenarios for the performance baseline (#20).
//
// Local (starts `bun run dev:mock` and reads its price-list token):
//   bun run perf:scenarios
// Deployed preview or production:
//   PERF_BASE_URL=https://preview.example.vercel.app PERF_PRICE_LIST_TOKEN=<token> bun run perf:scenarios
//
// Options (env): PERF_RUNS=3, PERF_PRODUCT_MODEL, PERF_TYPING_QUERY,
// PERF_OUTPUT=<json path>, PERF_JSON=1, PERF_VERBOSE=1.
//
// Each scenario runs three times and reports the median. Cold entries use a
// fresh context with the HTTP cache disabled. Nothing here is CI-blocking yet.
import { writeFileSync } from 'node:fs'
import os from 'node:os'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { attachPlaywrightStorageGuard } from '../dev-mock/storage-proxy.mjs'
import { startLocalServer } from './local-server.mjs'

const VIEWPORT = { width: 1366, height: 900 }
const READY_TIMEOUT_MS = 90_000
const RUNS = Math.max(1, Number(process.env.PERF_RUNS) || 3)
const TYPING_QUERY = process.env.PERF_TYPING_QUERY || 'LED'

const round = (value) => (value === null || value === undefined ? null : Math.round(value))
const sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

function median(values) {
  const sorted = values
    .filter((value) => typeof value === 'number' && Number.isFinite(value))
    .toSorted((a, b) => a - b)
  if (sorted.length === 0) {
    return null
  }
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function percentile(values, fraction) {
  const sorted = values
    .filter((value) => typeof value === 'number' && Number.isFinite(value))
    .toSorted((a, b) => a - b)
  if (sorted.length === 0) {
    return null
  }
  const index = Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)
  return sorted[Math.max(0, index)]
}

function stats(values) {
  return {
    median: round(median(values)),
    p95: round(percentile(values, 0.95)),
    samples: values.map(round),
  }
}

function machineProfile() {
  const cpus = os.cpus()
  return {
    platform: os.platform(),
    release: os.release(),
    arch: os.arch(),
    cpu: cpus[0]?.model?.trim() ?? 'unknown',
    cpuCount: cpus.length,
    memoryGB: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
    node: process.version,
  }
}

async function waitForCatalog(page) {
  await page.locator('a[href^="/producto/"]').first().waitFor({
    state: 'visible',
    timeout: READY_TIMEOUT_MS,
  })
}

async function newPage(browser, { cache = true } = {}) {
  const context = await browser.newContext({ viewport: VIEWPORT })
  await attachPlaywrightStorageGuard(context)
  // Timestamp the real click event, after Playwright's actionability checks and
  // scrolling, so a hop measures the app, not the automation.
  await context.addInitScript(() => {
    window.__lastClickAt = null
    window.__clickScrollY = null
    document.addEventListener(
      'click',
      () => {
        window.__lastClickAt = performance.now()
        window.__clickScrollY = window.scrollY
      },
      true,
    )
  })
  if (!cache) {
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
    return { context, page }
  }
  return { context, page: await context.newPage() }
}

// Arm an in-page check that records the first frame the destination is visible,
// so Playwright's polling after the fact does not inflate the number.
async function armHop(page, kind) {
  await page.evaluate((kind) => {
    const ready = () => {
      if (kind === 'product') {
        return (
          location.pathname.startsWith('/producto/') &&
          [...document.querySelectorAll('a')].some((link) => {
            const rect = link.getBoundingClientRect()
            return (
              link.textContent?.includes('Volver a Productos') && rect.width > 0 && rect.height > 0
            )
          })
        )
      }
      return (
        location.pathname.startsWith('/productos') &&
        [...document.querySelectorAll('a[href^="/producto/"]')].some((link) => {
          const rect = link.getBoundingClientRect()
          return rect.width > 0 && rect.height > 0
        })
      )
    }
    // Keep the state on a local object and give each arm a token, so a loop from
    // an earlier hop can neither write this hop's end nor keep running.
    const hop = { kind, end: null }
    const token = (window.__perfHopToken ?? 0) + 1
    window.__perfHopToken = token
    window.__perfHop = hop
    const tick = () => {
      if (window.__perfHopToken !== token) {
        return
      }
      if (hop.end === null && ready()) {
        hop.end = performance.now()
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }, kind)
}

async function clickToVisible(page, click, kind, settle) {
  await armHop(page, kind)
  await page.evaluate(() => {
    window.__lastClickAt = null
    window.__clickScrollY = null
  })
  await click()
  await page.waitForFunction(() => window.__perfHop && window.__perfHop.end !== null, undefined, {
    timeout: READY_TIMEOUT_MS,
  })
  const measured = await page.evaluate(() => ({
    elapsedMs: window.__lastClickAt === null ? null : window.__perfHop.end - window.__lastClickAt,
    scrollAtClick: window.__clickScrollY,
  }))
  await settle()
  return measured
}

// Browser back has no Playwright click to timestamp: arm the in-page check, then
// record the start and call history.back in the same browser callback.
async function historyBackToVisible(page, settle) {
  await armHop(page, 'catalog')
  await page.evaluate(() => {
    window.__lastClickAt = performance.now()
    window.__clickScrollY = window.scrollY
    history.back()
  })
  await page.waitForFunction(() => window.__perfHop && window.__perfHop.end !== null, undefined, {
    timeout: READY_TIMEOUT_MS,
  })
  const elapsedMs = await page.evaluate(() => window.__perfHop.end - window.__lastClickAt)
  await settle()
  return elapsedMs
}

async function waitForLcpSettle(page, { quietMs = 500, timeoutMs = 5000 } = {}) {
  const deadline = Date.now() + timeoutMs
  let last = -1
  let stableSince = Date.now()
  while (Date.now() < deadline) {
    const value = await page.evaluate(() => window.__perfLcp || 0)
    if (value !== last) {
      last = value
      stableSince = Date.now()
    } else if (Date.now() - stableSince >= quietMs) {
      return
    }
    await sleep(100)
  }
}

async function measureColdEntry(browser, baseUrl, path, readySelector) {
  const samples = []
  for (let run = 0; run < RUNS; run += 1) {
    const { context, page } = await newPage(browser, { cache: false })
    await context.addInitScript(() => {
      window.__perfLcp = 0
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            window.__perfLcp = Math.max(window.__perfLcp, entry.startTime)
          }
        }).observe({ type: 'largest-contentful-paint', buffered: true })
      } catch {
        // Older engines without LCP: report null.
      }
    })
    await page.goto(new URL(path, baseUrl).href, {
      waitUntil: 'domcontentloaded',
      timeout: READY_TIMEOUT_MS,
    })
    await page.locator(readySelector).first().waitFor({
      state: 'visible',
      timeout: READY_TIMEOUT_MS,
    })
    const usableMs = await page.evaluate(() => performance.now())
    try {
      await page.waitForLoadState('load', { timeout: 5000 })
    } catch {
      // Slow subresources: LCP settling below still covers late candidates.
    }
    // LCP can move until the last image/video paints; wait for it to stop moving.
    await waitForLcpSettle(page)
    const rest = await page.evaluate(() => {
      const navigation = performance.getEntriesByType('navigation')[0]
      return {
        lcpMs: window.__perfLcp || null,
        ttfbMs: navigation?.responseStart ?? null,
        domContentLoadedMs: navigation?.domContentLoadedEventEnd ?? null,
      }
    })
    await context.close()
    samples.push({ usableMs, ...rest })
  }
  return {
    runs: samples,
    usableMs: stats(samples.map((sample) => sample.usableMs)),
    lcpMs: stats(samples.map((sample) => sample.lcpMs)),
    ttfbMs: stats(samples.map((sample) => sample.ttfbMs)),
  }
}

async function resolveProductModel(browser, baseUrl) {
  const { context, page } = await newPage(browser)
  try {
    await page.goto(new URL('/productos', baseUrl).href, {
      waitUntil: 'domcontentloaded',
      timeout: READY_TIMEOUT_MS,
    })
    await waitForCatalog(page)
    const href = await page.locator('a[href^="/producto/"]').first().getAttribute('href')
    const model = href?.replace(/^\/producto\//, '')
    if (!model) {
      throw new Error('Could not find a product link on /productos.')
    }
    return decodeURIComponent(model)
  } finally {
    await context.close()
  }
}

async function measureWarmNavigation(browser, baseUrl) {
  const samples = []
  for (let run = 0; run < RUNS; run += 1) {
    const { context, page } = await newPage(browser)
    try {
      await page.goto(new URL('/', baseUrl).href, {
        waitUntil: 'domcontentloaded',
        timeout: READY_TIMEOUT_MS,
      })
      await page.locator('h1').first().waitFor({ state: 'visible', timeout: READY_TIMEOUT_MS })
      // Let the home screen finish its catalog read so the hop measures navigation,
      // not a data fetch that was already in flight.
      await waitForCatalog(page)

      const catalogLink = page.getByRole('link', { name: 'Ver Todos los Productos' })
      await catalogLink.waitFor({ state: 'visible', timeout: READY_TIMEOUT_MS })
      const homeToCatalog = await clickToVisible(
        page,
        () => catalogLink.click(),
        'catalog',
        async () => {
          await page.waitForURL('**/productos')
          await waitForCatalog(page)
        },
      )

      await page.fill('input[placeholder="Buscar productos..."]', 'SPL')
      await page.waitForURL(/[?&]q=SPL/)
      await waitForCatalog(page)

      const pageTwo = page.getByRole('button', { name: '2', exact: true })
      const usedPageTwo = (await pageTwo.count()) > 0
      if (usedPageTwo) {
        await pageTwo.first().click()
        await page.waitForURL(/[?&]pagina=2/)
        await waitForCatalog(page)
      }

      await page.evaluate(() => {
        document.documentElement.style.scrollBehavior = 'auto'
        window.scrollTo(0, 650)
      })
      const scrollBefore = await page.evaluate(() => window.scrollY)
      const productHref = await page.locator('a[href^="/producto/"]').first().getAttribute('href')
      if (!productHref) {
        throw new Error('Could not find a product link after filtering the catalog.')
      }
      const productLink = page.locator(`a[href="${productHref}"]`).first()
      const backLink = page.getByRole('link', { name: 'Volver a Productos' })

      const catalogToProduct = await clickToVisible(
        page,
        () => productLink.click(),
        'product',
        async () => {
          await page.waitForURL('**/producto/**')
          await backLink.waitFor({ state: 'visible', timeout: READY_TIMEOUT_MS })
        },
      )

      const back = await clickToVisible(
        page,
        () => backLink.click(),
        'catalog',
        async () => {
          await page.waitForURL(/\/productos/)
          await waitForCatalog(page)
        },
      )
      await page.waitForTimeout(150)
      const restored = await page.evaluate(() => ({
        path: location.pathname,
        search: location.search,
        query: document.querySelector('input[placeholder="Buscar productos..."]')?.value ?? '',
        scrollY: window.scrollY,
      }))

      await productLink.click()
      await page.waitForURL('**/producto/**')
      await backLink.waitFor({ state: 'visible', timeout: READY_TIMEOUT_MS })
      const browserBackMs = await historyBackToVisible(page, async () => {
        await page.waitForURL(/\/productos/)
        await waitForCatalog(page)
      })
      const browserBackSearch = await page.evaluate(() => location.search)

      samples.push({
        homeToCatalogMs: homeToCatalog.elapsedMs,
        catalogToProductMs: catalogToProduct.elapsedMs,
        backLinkMs: back.elapsedMs,
        browserBackMs,
        restored,
        browserBackSearch,
        usedPageTwo,
        scrollBefore,
        scrollAtProductClick: catalogToProduct.scrollAtClick,
        scrollAtBackClick: back.scrollAtClick,
      })
    } finally {
      await context.close()
    }
  }

  const last = samples.at(-1)
  return {
    runs: samples,
    homeToCatalogMs: stats(samples.map((sample) => sample.homeToCatalogMs)),
    catalogToProductMs: stats(samples.map((sample) => sample.catalogToProductMs)),
    backLinkMs: stats(samples.map((sample) => sample.backLinkMs)),
    browserBackMs: stats(samples.map((sample) => sample.browserBackMs)),
    restored: {
      query: last?.restored.query === 'SPL',
      page: last?.restored.search.includes('pagina=2') ?? false,
      scrollAtProductClick: last?.scrollAtProductClick ?? null,
      scrollAtBackClick: last?.scrollAtBackClick ?? null,
      scrollRestored: last?.restored.scrollY ?? null,
    },
  }
}

async function measureTyping(browser, baseUrl) {
  const samples = []
  for (let run = 0; run < RUNS; run += 1) {
    const { context, page } = await newPage(browser)
    try {
      await page.goto(new URL('/productos', baseUrl).href, {
        waitUntil: 'domcontentloaded',
        timeout: READY_TIMEOUT_MS,
      })
      await waitForCatalog(page)
      const totalProducts = await page.evaluate(() => {
        const match = /(\d+)\s+productos encontrados/.exec(document.body.innerText)
        return match ? Number(match[1]) : null
      })

      const input = page.locator('input[placeholder="Buscar productos..."]')
      await input.click()
      await page.evaluate(() => {
        window.__typing = { paint: [], events: [] }
        document.addEventListener(
          'input',
          () => {
            const start = performance.now()
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                window.__typing.paint.push(performance.now() - start)
              }),
            )
          },
          true,
        )
        try {
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              if (entry.name === 'input') {
                window.__typing.events.push({ duration: entry.duration })
              }
            }
          }).observe({ type: 'event', durationThreshold: 16, buffered: true })
        } catch {
          // Event Timing is unavailable: keep the paint measurement.
        }
      })

      for (let index = 0; index < TYPING_QUERY.length; index += 1) {
        await page.keyboard.type(TYPING_QUERY[index])
        await page.waitForFunction((count) => window.__typing.paint.length >= count, index + 1, {
          timeout: 5000,
        })
        await sleep(120)
      }

      const measured = await page.evaluate(() => window.__typing)
      const filteredProducts = await page.evaluate(() => {
        const match = /(\d+)\s+productos encontrados/.exec(document.body.innerText)
        return match ? Number(match[1]) : null
      })
      samples.push({
        totalProducts,
        filteredProducts,
        paint: measured.paint,
        eventDurations: measured.events.map((entry) => entry.duration),
      })
    } finally {
      await context.close()
    }
  }

  const allPaint = samples.flatMap((sample) => sample.paint)
  const allEvents = samples.flatMap((sample) => sample.eventDurations)
  return {
    query: TYPING_QUERY,
    totalProducts: samples.at(-1)?.totalProducts ?? null,
    filteredProducts: samples.at(-1)?.filteredProducts ?? null,
    // One paint sample per keystroke (double rAF after the input event).
    inputToPaintMs: stats(allPaint),
    keystrokes: allPaint.length,
    // Event Timing only reports input entries at or above 16 ms; report its max.
    eventTimingMs: {
      max: allEvents.length === 0 ? null : round(Math.max(...allEvents)),
      samples: allEvents.map(round),
    },
  }
}

const line = (label, value) => console.log(`${label.padEnd(34)}${value}`)

function printReport(report) {
  console.log(`Perf scenarios against ${report.baseUrl}`)
  console.log(`runs per scenario: ${report.runs} (median)`)
  console.log(
    `machine: ${report.machine.cpu} · ${report.machine.cpuCount} vCPU · ${report.machine.memoryGB} GB · node ${report.machine.node}`,
  )
  console.log('')
  console.log('Cold entry (fresh context, HTTP cache disabled)')
  console.log(
    '  ' + 'route'.padEnd(22) + 'usable'.padStart(10) + 'LCP'.padStart(10) + 'TTFB'.padStart(10),
  )
  for (const route of report.coldEntry) {
    if (route.error) {
      console.log('  ' + route.route.padEnd(22) + `error: ${route.error}`)
      continue
    }
    console.log(
      '  ' +
        route.route.padEnd(22) +
        `${route.usableMs.median} ms`.padStart(10) +
        `${route.lcpMs.median ?? 'n/a'} ms`.padStart(10) +
        `${route.ttfbMs.median ?? 'n/a'} ms`.padStart(10),
    )
  }
  console.log('')
  console.log('Warm navigation (SPA, cache on, click to visible content)')
  line('home -> catalog', `${report.warmNavigation.homeToCatalogMs.median} ms`)
  line('catalog -> product', `${report.warmNavigation.catalogToProductMs.median} ms`)
  line('product -> catalog (back link)', `${report.warmNavigation.backLinkMs.median} ms`)
  line('product -> catalog (browser back)', `${report.warmNavigation.browserBackMs.median} ms`)
  line(
    'state restored (query/page)',
    `${report.warmNavigation.restored.query}/${report.warmNavigation.restored.page}`,
  )
  line(
    'scroll px (clicked/restored)',
    `${report.warmNavigation.restored.scrollAtProductClick ?? 'n/a'}/${report.warmNavigation.restored.scrollRestored ?? 'n/a'}`,
  )
  console.log('')
  console.log(
    `Typing while filtering (${report.typing.totalProducts ?? '?'} products, query "${report.typing.query}", ${report.typing.keystrokes} keystrokes)`,
  )
  line('per-keystroke input -> paint (median)', `${report.typing.inputToPaintMs.median} ms`)
  line('per-keystroke input -> paint (p95)', `${report.typing.inputToPaintMs.p95} ms`)
  line('Event Timing input max (>= 16 ms)', `${report.typing.eventTimingMs.max ?? 'n/a'} ms`)
  line('products after filter', String(report.typing.filteredProducts ?? '?'))
}

export async function runScenarios(options) {
  const {
    baseUrl,
    token = null,
    model: providedModel = null,
    outputPath = null,
    json = false,
    stop = null,
  } = options

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl,
    runs: RUNS,
    machine: machineProfile(),
    coldEntry: [],
    warmNavigation: null,
    typing: null,
  }

  try {
    let model = providedModel
    if (!model) {
      try {
        model = await resolveProductModel(browser, baseUrl)
      } catch (error) {
        throw new Error(`Could not discover a product model: ${error.message}`, { cause: error })
      }
    }
    report.productModel = model

    const routes = [
      { route: '/', path: '/', ready: 'h1' },
      { route: '/productos', path: '/productos', ready: 'a[href^="/producto/"]' },
      {
        route: '/producto/:model',
        path: `/producto/${encodeURIComponent(model)}`,
        ready: 'a:has-text("Volver a Productos")',
      },
    ]
    if (token) {
      routes.push({ route: '/lista/:token', path: `/lista/${token}`, ready: '#lista h2' })
    } else {
      report.skipped = ['/lista/:token (set PERF_PRICE_LIST_TOKEN to include it)']
    }

    for (const route of routes) {
      try {
        const result = await measureColdEntry(browser, baseUrl, route.path, route.ready)
        report.coldEntry.push({ route: route.route, ...result })
      } catch (error) {
        report.coldEntry.push({ route: route.route, error: error.message })
      }
    }

    report.warmNavigation = await measureWarmNavigation(browser, baseUrl)
    report.typing = await measureTyping(browser, baseUrl)
  } finally {
    await browser.close()
    stop?.()
  }

  if (outputPath) {
    writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`)
  }
  if (json || process.env.PERF_JSON) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    printReport(report)
    if (outputPath) {
      console.log(`\nWrote ${outputPath}`)
    }
  }
  return report
}

async function main() {
  let local = null
  let baseUrl = process.env.PERF_BASE_URL
  let token = process.env.PERF_PRICE_LIST_TOKEN || null
  if (!baseUrl) {
    local = await startLocalServer()
    baseUrl = local.baseUrl
    token = token || local.token
    console.log(`Started dev:mock on ${baseUrl}`)
  }

  const outputPath = process.env.PERF_OUTPUT || null
  await runScenarios({
    baseUrl,
    token,
    model: process.env.PERF_PRODUCT_MODEL || null,
    outputPath,
    json: Boolean(process.env.PERF_JSON),
    stop: local ? local.stop : null,
  })
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly) {
  try {
    await main()
  } catch (error) {
    console.error(error)
    process.exit(1)
  }
}
