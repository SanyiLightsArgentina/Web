// Vite manifest accounting shared by the byte report and the CI budgets.
//
// Each asset is counted once. Shell assets are the static closure of
// index.html. A route adds its code-split route component and that component's
// direct dynamic imports (the home page renders its below-fold sections inside
// Suspense), then the union is deduplicated.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'

export const JS = /\.(?:m?js)$/i

export const ROUTES = [
  {
    route: '/',
    name: 'home',
    source: 'src/routes/index.tsx?tsr-split=component',
  },
  {
    route: '/productos',
    name: 'catalog',
    source: 'src/routes/productos.tsx?tsr-split=component',
    fallback: 'src/pages/Products.tsx',
  },
  {
    route: '/producto/:model',
    name: 'product',
    source: 'src/routes/producto.$model.tsx?tsr-split=component',
    fallback: 'src/pages/ProductDetail.tsx',
  },
  {
    route: '/lista/:token',
    name: 'price-list',
    source: 'src/routes/lista.$token.tsx?tsr-split=component',
    fallback: 'src/pages/PriceList.tsx',
  },
]

export function loadManifest(distDir = join(process.cwd(), 'apps', 'web', 'dist')) {
  const manifestPath = join(distDir, '.vite', 'manifest.json')
  if (!existsSync(manifestPath)) {
    throw new Error(
      `Missing ${manifestPath}.\nRun "bun run build" first: it writes the manifest because vite.config.ts sets build.manifest: true.`,
    )
  }
  return {
    distDir,
    manifestPath,
    manifest: JSON.parse(readFileSync(manifestPath, 'utf8')),
  }
}

export function resolveEntry(manifest, source) {
  if (!source) {
    return null
  }
  if (manifest[source]) {
    return source
  }
  const match = Object.keys(manifest).find(
    (key) => manifest[key]?.src === source || key.endsWith(`/${source}`),
  )
  return match ?? null
}

export function closure(manifest, entryKey, seen = new Set()) {
  if (!entryKey || seen.has(entryKey) || !manifest[entryKey]) {
    return seen
  }
  seen.add(entryKey)
  for (const imported of manifest[entryKey].imports ?? []) {
    closure(manifest, imported, seen)
  }
  return seen
}

export function collectFiles(manifest, entryKeys) {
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

export function routeKeys(manifest, route) {
  const entry = resolveEntry(manifest, route.source) ?? resolveEntry(manifest, route.fallback)
  if (!entry) {
    const fallback = route.fallback ? ` (or ${route.fallback})` : ''
    throw new Error(`Could not find ${route.source}${fallback} in the Vite manifest.`)
  }
  const keys = closure(manifest, entry)
  const sources = [...keys].filter((key) => key === entry || /^src\/pages\/[^/]+\.tsx$/.test(key))
  for (const key of sources) {
    for (const dynamicKey of manifest[key]?.dynamicImports ?? []) {
      closure(manifest, dynamicKey, keys)
    }
  }
  return { entry, keys }
}

export function createSizeReader(distDir, { compression = true } = {}) {
  const sizeCache = new Map()
  const sizeOf = (file) => {
    if (!sizeCache.has(file)) {
      const path = join(distDir, file)
      if (!existsSync(path)) {
        throw new Error(`Manifest references a missing file: ${file}`)
      }
      const raw = readFileSync(path)
      const size = { raw: raw.length }
      if (compression) {
        size.brotli = brotliCompressSync(raw, {
          params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
        }).length
      }
      sizeCache.set(file, size)
    }
    return sizeCache.get(file)
  }
  const totals = (files) => {
    let raw = 0
    let brotli = 0
    for (const file of files) {
      const size = sizeOf(file)
      raw += size.raw
      brotli += size.brotli ?? 0
    }
    const total = { raw, files: [...files] }
    if (compression) {
      total.brotli = brotli
    }
    return total
  }
  return { sizeOf, totals }
}

export function buildByteReport({
  distDir = join(process.cwd(), 'apps', 'web', 'dist'),
  routes = ROUTES,
  compression = true,
} = {}) {
  const { manifest } = loadManifest(distDir)
  const { totals } = createSizeReader(distDir, { compression })

  const shellKey = resolveEntry(manifest, 'index.html')
  if (!shellKey) {
    throw new Error('Could not find the index.html entry in the Vite manifest.')
  }
  const shellKeys = closure(manifest, shellKey)
  const shellFiles = collectFiles(manifest, shellKeys)
  const shellJs = totals([...shellFiles.files].filter((file) => JS.test(file)))

  const report = {
    manifest: '.vite/manifest.json',
    compression: compression ? 'brotli quality 11' : 'raw',
    generatedAt: new Date().toISOString(),
    shell: {
      js: shellJs,
      css: totals([...shellFiles.css]),
    },
    routes: [],
  }

  for (const route of routes) {
    const { entry, keys } = routeKeys(manifest, route)
    const routeFiles = collectFiles(manifest, keys)
    const unionKeys = new Set([...shellKeys, ...keys])
    const unionFiles = collectFiles(manifest, unionKeys)

    const allJs = new Set([...unionFiles.files].filter((file) => JS.test(file)))
    const shellJsSet = new Set([...shellFiles.files].filter((file) => JS.test(file)))
    const routeOnlyJs = new Set(
      [...routeFiles.files].filter((file) => JS.test(file) && !shellJsSet.has(file)),
    )

    report.routes.push({
      route: route.route,
      name: route.name,
      entry,
      totalColdEntryJs: totals(allJs),
      routeStartupJs: totals([...routeOnlyJs].filter((file) => allJs.has(file))),
      firstViewCss: totals([...unionFiles.css]),
    })
  }

  return report
}
