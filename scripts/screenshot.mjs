// Screenshot a page of the running `bun run dev:mock`, signed in when asked.
//
//   node scripts/screenshot.mjs <path> --out <file.png> [--as admin|vendedor]
//                               [--width 1280] [--height 800] [--dark] [--full]
//
// <path> is relative to the mock's Vite URL (read from .dev-mock.json), e.g.
// `/admin?tab=clients`. --as signs in through /admin or /vendedores first; the mock
// accepts any password, and a username that starts with "vendedor" is a seller.
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    as: { type: 'string' },
    width: { type: 'string', default: '1280' },
    height: { type: 'string', default: '800' },
    dark: { type: 'boolean', default: false },
    full: { type: 'boolean', default: false },
  },
})

const [target = '/'] = positionals
if (!values.out) {
  throw new Error('Pass --out <file.png>.')
}
if (values.as && !['admin', 'vendedor'].includes(values.as)) {
  throw new Error('--as takes admin or vendedor.')
}

const stateFile = path.resolve(import.meta.dirname, '../.dev-mock.json')
if (!fs.existsSync(stateFile)) {
  throw new Error('No mock running for this checkout. Start it with `bun run dev:mock`.')
}
const { vite } = JSON.parse(fs.readFileSync(stateFile, 'utf8'))

const browser = await chromium.launch()
try {
  const page = await browser.newPage({
    viewport: { width: Number(values.width), height: Number(values.height) },
    colorScheme: values.dark ? 'dark' : 'light',
  })
  if (values.as) {
    await page.goto(`${vite}${values.as === 'admin' ? '/admin' : '/vendedores'}`)
    await page.fill('#username', values.as)
    await page.fill('#password', 'mock')
    await page.click('button[type=submit]')
    await page.waitForSelector('#password', { state: 'detached' })
  }
  await page.goto(`${vite}${target}`)
  await page.waitForLoadState('networkidle')
  fs.mkdirSync(path.dirname(path.resolve(values.out)), { recursive: true })
  await page.screenshot({ path: values.out, fullPage: values.full })
  console.log(path.resolve(values.out))
} finally {
  await browser.close()
}
