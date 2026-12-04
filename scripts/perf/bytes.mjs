// Per-route Brotli sizes straight from the Vite build manifest.
//
// Usage:
//   bun run build                 # writes dist/.vite/manifest.json (build.manifest: true)
//   bun run perf:bytes            # human table
//   bun run perf:bytes -- --json  # machine-readable report
//
// Every asset is counted once. A route's "total cold-entry JS" is the shell
// closure (index.html entry, its static imports, layouts and preloads) plus the
// route chunk closure. "Route-specific startup JS" is the route closure minus
// what the shell already loads. "First-view CSS" is every CSS file in both
// closures, again deduplicated.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'

const ROOT = process.cwd()
const DIST = join(ROOT, 'dist')
const MANIFEST_PATH = join(DIST, '.vite', 'manifest.json')

const ROUTES = [
  { route: '/', source: 'index.html', name: 'home' },
  { route: '/productos', source: 'src/pages/Products.tsx', name: 'catalog' },
  { route: '/producto/:model', source: 'src/pages/ProductDetail.tsx', name: 'product' },
  { route: '/lista/:token', source: 'src/pages/PriceList.tsx', name: 'price-list' },
]

const JS = /\.(?:m?js)$/i

function fail(message) {
  console.error(message)
  process.exit(1)
}

if (!existsSync(MANIFEST_PATH)) {
  fail(
    `Missing ${MANIFEST_PATH}.\nRun "bun run build" first: it writes the manifest because vite.config.ts sets build.manifest: true.`,
  )
}

const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'))

function resolveEntry(source) {
  if (manifest[source]) {
    return source
  }
  const match = Object.keys(manifest).find(
    (key) => manifest[key]?.src === source || key.endsWith(`/${source}`),
  )
  return match ?? null
}

function closure(entryKey, seen = new Set()) {
  if (!entryKey || seen.has(entryKey) || !manifest[entryKey]) {
    return seen
  }
  seen.add(entryKey)
  for (const imported of manifest[entryKey].imports ?? []) {
    closure(imported, seen)
  }
  return seen
}

function collectFiles(entryKeys) {
  const files = new Set()
  const css = new Set()
  for (const key of entryKeys) {
    const entry = manifest[key]
    if (!entry) {
      continue
    }
    if (entry.file) {
      files.add(entry.file)
    }
    for (const file of entry.css ?? []) {
      css.add(file)
    }
    for (const file of entry.assets ?? []) {
      files.add(file)
    }
  }
  return { files, css }
}

const sizeCache = new Map()
function sizeOf(file) {
  if (!sizeCache.has(file)) {
    const path = join(DIST, file)
    if (!existsSync(path)) {
      throw new Error(`Manifest references a missing file: ${file}`)
    }
    const raw = readFileSync(path)
    const brotli = brotliCompressSync(raw, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
    })
    sizeCache.set(file, { raw: raw.length, brotli: brotli.length })
  }
  return sizeCache.get(file)
}

function totals(files) {
  let raw = 0
  let brotli = 0
  for (const file of files) {
    const size = sizeOf(file)
    raw += size.raw
    brotli += size.brotli
  }
  return { raw, brotli, files: [...files] }
}

const shellKey = resolveEntry('index.html')
if (!shellKey) {
  fail('Could not find the index.html entry in the Vite manifest.')
}
const shellKeys = closure(shellKey)
const shellFiles = collectFiles(shellKeys)
const shellJs = totals([...shellFiles.files].filter((file) => JS.test(file)))

const report = {
  manifest: '.vite/manifest.json',
  compression: 'brotli quality 11',
  generatedAt: new Date().toISOString(),
  shell: {
    js: shellJs,
    css: totals([...shellFiles.css]),
  },
  routes: [],
}

for (const { route, source, name } of ROUTES) {
  const routeKey = source === 'index.html' ? shellKey : resolveEntry(source)
  if (!routeKey) {
    fail(`Could not find ${source} in the Vite manifest.`)
  }
  const routeKeys = closure(routeKey)
  const routeFiles = collectFiles(routeKeys)
  const unionKeys = new Set([...shellKeys, ...routeKeys])
  const unionFiles = collectFiles(unionKeys)

  const allJs = new Set([...unionFiles.files].filter((file) => JS.test(file)))
  const shellJsSet = new Set([...shellFiles.files].filter((file) => JS.test(file)))
  const routeOnlyJs = new Set(
    [...routeFiles.files].filter((file) => JS.test(file) && !shellJsSet.has(file)),
  )

  report.routes.push({
    route,
    name,
    entry: routeKey,
    totalColdEntryJs: totals(allJs),
    routeStartupJs: totals([...routeOnlyJs].filter((file) => allJs.has(file))),
    firstViewCss: totals([...unionFiles.css]),
  })
}

const kB = (bytes) => `${(bytes / 1000).toFixed(1)} kB`

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(report, null, 2))
} else {
  console.log(`Vite manifest: ${report.manifest} (${report.compression})`)
  console.log(
    `Shell (index.html): ${kB(shellJs.brotli)} JS, ${kB(report.shell.css.brotli)} CSS (all of it ships to every route)`,
  )
  console.log('')
  console.log(
    [
      'route'.padEnd(22),
      'total JS'.padStart(12),
      'route JS'.padStart(12),
      'first-view CSS'.padStart(16),
      'total raw JS'.padStart(14),
    ].join(''),
  )
  for (const row of report.routes) {
    console.log(
      [
        row.route.padEnd(22),
        kB(row.totalColdEntryJs.brotli).padStart(12),
        kB(row.routeStartupJs.brotli).padStart(12),
        kB(row.firstViewCss.brotli).padStart(16),
        kB(row.totalColdEntryJs.raw).padStart(14),
      ].join(''),
    )
  }
  console.log('')
  console.log('Each asset is counted once across shell, layouts, route chunks and preloads.')
}
