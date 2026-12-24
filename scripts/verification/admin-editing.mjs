// Edits every Site section and a Product with video in the panel, and checks the public site.
// Run once against a fresh `bun run dev:mock`; everything it writes stays in that local database:
//   bun run dev:mock                                   # in another terminal
//   node scripts/verification/admin-editing.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const stateFile = path.resolve(import.meta.dirname, '../../.dev-mock.json')
if (!fs.existsSync(stateFile)) {
  throw new Error('No mock running for this checkout. Start it with `bun run dev:mock`.')
}
const { mock, vite } = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
const logo = path.resolve(import.meta.dirname, '../../apps/web/src/assets/logo.png')
const mp4 = { name: 'prueba.mp4', mimeType: 'video/mp4', buffer: Buffer.from('ftypisom') }

const read = async (route) => (await fetch(`${mock}${route}`)).json()
const section = async (key) =>
  (await read('/catalog/site-settings')).find((row) => row.key === key)?.value

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
  page.setDefaultTimeout(20_000)
  const openTab = (tab) => page.goto(`${vite}/admin?tab=${tab}`)
  const button = (name) => page.getByRole('button', { name, exact: true })
  /** Clicks a save button and waits for the Worker to accept it. */
  const save = async (name) => {
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) => ['POST', 'PUT', 'PATCH'].includes(r.request().method()) && r.url().startsWith(mock),
      ),
      button(name).click(),
    ])
    assert.ok(response.ok(), `${name}: ${response.status()} ${await response.text()}`)
  }

  await page.goto(`${vite}/admin`)
  await page.fill('#username', 'admin')
  await page.fill('#password', 'mock')
  await page.click('button[type=submit]')
  await page.waitForSelector('#password', { state: 'detached' })

  await openTab('hero')
  await page.getByLabel('Título', { exact: true }).first().fill('Hero de prueba')
  await save('Guardar cambios')
  assert.equal((await section('hero'))[0].title, 'Hero de prueba')

  await openTab('videos')
  await page.getByLabel('Título del video').first().fill('Video de prueba')
  await page.locator('input[type=file]').first().setInputFiles(mp4)
  await page.waitForFunction(() =>
    document.querySelector('input[type=url]').value.includes('/media/product-videos/site/'),
  )
  await save('Guardar cambios')
  const [video] = (await section('videos')).items
  assert.equal(video.title, 'Video de prueba')
  assert.equal(await (await fetch(video.url)).text(), 'ftypisom')

  await openTab('contact')
  await page.getByLabel('Email').fill('prueba@example.com')
  await save('Guardar cambios')
  assert.equal((await section('contact')).email, 'prueba@example.com')
  console.log('PASS: hero, videos (con MP4 subido) y contacto se guardan')

  await openTab('clients')
  for (const [index, company] of ['Empresa A', 'Empresa B'].entries()) {
    await button('Agregar empresa').click()
    await page.getByPlaceholder('Nombre de la empresa').nth(index).fill(company)
    await page
      .getByPlaceholder('https://empresa.com', { exact: true })
      .nth(index)
      .fill('https://example.com')
    await page.locator('input[type=file]').nth(index).setInputFiles(logo)
    await page.waitForFunction(
      (at) =>
        document.querySelectorAll('input[placeholder$="logo.png"]')[at].value.includes('/media/'),
      index,
    )
  }
  await button('Subir empresa 2').click()
  await save('Guardar clientes')
  assert.deepEqual(
    (await section('clients')).map(({ company }) => company),
    ['Empresa B', 'Empresa A'],
  )
  console.log('PASS: clientes con logo, reordenados y guardados')

  await openTab('products')
  await button('Agregar Producto').click()
  await page.fill('#model', 'MP4-TEST')
  await page.fill('#description', 'Prueba de carga MP4')
  await page.locator('input[type=file][accept*="video"]').setInputFiles(mp4)
  await page.route('**/media/product-videos/**', (route) =>
    route.request().method() === 'PUT' ? route.fulfill({ status: 500 }) : route.fallback(),
  )
  await button('Crear Producto').click()
  await page.getByText('No se pudo subir el archivo').first().waitFor()
  const created = async () =>
    (await read('/catalog/products')).find(({ model }) => model === 'MP4-TEST')
  assert.equal(await created(), undefined)
  assert.equal(await page.inputValue('#model'), 'MP4-TEST')
  await page.unroute('**/media/product-videos/**')
  await button('Crear Producto').click()
  await page.waitForSelector('#model', { state: 'detached' })
  const [productVideo] = (await created()).videos
  assert.equal(await (await fetch(productVideo)).text(), 'ftypisom')
  console.log('PASS: una carga MP4 fallida no guarda ni pierde el formulario; reintentar guarda')

  await page.goto(`${vite}/`)
  await page.getByText('Hero de prueba').first().waitFor()
  await page.getByText('prueba@example.com').first().waitFor()
  await page.goto(`${vite}/videos`)
  await page.getByText('Video de prueba').first().waitFor()
  await page.goto(`${vite}/producto/MP4-TEST`)
  await page.getByText('Prueba de carga MP4').first().waitFor()
  console.log('PASS: el sitio público muestra los cambios')
} finally {
  await browser.close()
}
