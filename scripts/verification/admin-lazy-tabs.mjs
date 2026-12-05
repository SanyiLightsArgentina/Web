// Cold entry checks for the lazy admin tabs and the lazy search overlay.
// Run against `bun run dev:mock`:
//
//   node scripts/verification/admin-lazy-tabs.mjs
//
// Every check uses a fresh browser context (empty HTTP cache, saved session) and
// slows the tab's module request so the loading state is observable. A cold tap
// means no hover and no focus: the mobile sheet is opened and tapped directly.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const stateFile = path.resolve(import.meta.dirname, '../../.dev-mock.json')
if (!fs.existsSync(stateFile)) {
  throw new Error('No mock running for this checkout. Start it with `bun run dev:mock`.')
}
const { vite } = JSON.parse(fs.readFileSync(stateFile, 'utf8'))

const TABS = [
  {
    value: 'products',
    label: 'Productos',
    module: '/src/components/admin/ProductsTab.tsx',
    ready: (page) => page.getByPlaceholder('Buscar productos...'),
  },
  {
    value: 'categories',
    label: 'Categorías',
    module: '/src/components/ui/category-manager.tsx',
    ready: (page) => page.getByText('Gestión de Categorías'),
  },
  {
    value: 'prices',
    label: 'Lista de precios',
    module: '/src/components/admin/PriceListTab.tsx',
    ready: (page) => page.getByRole('button', { name: 'Subir lista nueva' }),
  },
  {
    value: 'sellers',
    label: 'Vendedores',
    module: '/src/components/admin/SellersTab.tsx',
    ready: (page) => page.getByText('Cuentas de vendedor'),
  },
  {
    value: 'hero',
    label: 'Hero',
    module: '/src/components/admin/SiteContentTab.tsx',
    ready: (page) => page.getByText('Hero de inicio'),
  },
  {
    value: 'videos',
    label: 'Videos',
    module: '/src/components/admin/SiteContentTab.tsx',
    ready: (page) => page.getByText('Página de videos'),
  },
  {
    value: 'contact',
    label: 'Contacto',
    module: '/src/components/admin/SiteContentTab.tsx',
    ready: (page) => page.getByText('Datos de contacto'),
  },
  {
    value: 'clients',
    label: 'Clientes',
    module: '/src/components/admin/ClientsTab.tsx',
    ready: (page) => page.getByRole('button', { name: 'Agregar empresa' }),
  },
  {
    value: 'metrics',
    label: 'Métricas',
    module: '/src/components/admin/MetricsTab.tsx',
    ready: (page) => page.getByText('Páginas vistas').first(),
  },
  {
    value: 'overview',
    label: 'Resumen',
    module: '/src/components/ui/admin-stats.tsx',
    ready: (page) => page.getByText('Total Productos'),
  },
]

const desktopViewport = { width: 1280, height: 800 }
const mobileViewport = { width: 390, height: 844 }

async function delayModule(page, modulePath) {
  await page.route(
    (url) => url.pathname === modulePath,
    async (route) => {
      await new Promise((resolve) => {
        setTimeout(resolve, 800)
      })
      await route.continue()
    },
  )
}

async function waitForTab(page, tab, label) {
  const loading = page.getByRole('status').filter({ hasText: 'Cargando sección...' })
  await loading.waitFor({ state: 'visible', timeout: 60_000 })
  await tab.ready(page).waitFor({ state: 'visible', timeout: 60_000 })
  assert.equal(await loading.count(), 0, `${label}: the loading state stayed on screen`)
}

const browser = await chromium.launch()
try {
  const signIn = await browser.newContext({ viewport: desktopViewport })
  const page = await signIn.newPage()
  await page.goto(`${vite}/admin`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await page.fill('#username', 'test-admin')
  await page.fill('#password', 'mock')
  await page.click('button[type=submit]')
  await page.locator('#password').waitFor({ state: 'detached' })
  await page.getByPlaceholder('Buscar productos...').waitFor({ state: 'visible' })
  const storageState = await signIn.storageState()
  await signIn.close()

  for (const tab of TABS) {
    const direct = await browser.newContext({ viewport: desktopViewport, storageState })
    const directPage = await direct.newPage()
    await delayModule(directPage, tab.module)
    await directPage.goto(`${vite}/admin?tab=${tab.value}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    })
    await waitForTab(directPage, tab, `direct /admin?tab=${tab.value}`)
    assert.equal(new URL(directPage.url()).searchParams.get('tab'), tab.value)
    console.log(`PASS: cold direct link /admin?tab=${tab.value}`)
    await direct.close()

    const mobile = await browser.newContext({
      viewport: mobileViewport,
      storageState,
      hasTouch: true,
    })
    const mobilePage = await mobile.newPage()
    const initial = tab.value === 'products' ? 'overview' : 'products'
    await mobilePage.goto(`${vite}/admin?tab=${initial}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    })
    await TABS.find((entry) => entry.value === initial)
      .ready(mobilePage)
      .waitFor({ state: 'visible' })
    await delayModule(mobilePage, tab.module)
    await mobilePage.getByRole('button', { name: 'Menú', exact: true }).click()
    await mobilePage.getByRole('button', { name: tab.label, exact: true }).click()
    await waitForTab(mobilePage, tab, `cold tap ${tab.value}`)
    console.log(`PASS: cold mobile tap on ${tab.value}`)
    await mobile.close()
  }

  const search = await browser.newContext({
    viewport: mobileViewport,
    storageState,
    hasTouch: true,
  })
  const searchPage = await search.newPage()
  await searchPage.route(
    (url) => url.pathname === '/src/components/ui/navigation-overlays.tsx',
    async (route) => {
      await new Promise((resolve) => {
        setTimeout(resolve, 800)
      })
      await route.continue()
    },
  )
  await searchPage.goto(`${vite}/`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await searchPage.getByRole('button', { name: 'Buscar productos', exact: true }).click()
  await searchPage.getByRole('dialog').getByText('Buscar Productos').waitFor({ timeout: 15_000 })
  console.log('PASS: cold tap opens the lazy search dialog')
  await search.close()
} finally {
  await browser.close()
}
