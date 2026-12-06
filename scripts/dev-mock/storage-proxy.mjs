// Local disk cache and stub responder for Supabase public Storage objects.
// Keeps `dev:mock`, `screenshot.mjs`, and Playwright perf scripts from burning
// production Supabase Cached Egress on repeated or cache-disabled runs.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const PUBLIC_STORAGE_PREFIX = '/storage/v1/object/public/'

const STUB_SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640">' +
    '<rect width="640" height="640" fill="#e5e7eb"/>' +
    '<rect x="220" y="220" width="200" height="200" rx="16" fill="#d1d5db"/>' +
    '</svg>',
)
const STUB_PDF = Buffer.from('%PDF-1.4\n%%EOF\n')

export function defaultCacheDir() {
  return process.env.DEV_MOCK_STORAGE_CACHE_DIR || path.join(os.tmpdir(), 'sanyi-dev-mock-storage')
}

export function storageMode(raw = process.env.DEV_MOCK_STORAGE) {
  return raw === 'stub' ? 'stub' : 'cache'
}

/**
 * Rewrite absolute upstream Supabase public Storage URLs in a JSON payload so
 * the browser fetches them from the local mock origin instead of production CDN.
 */
export function rewriteUpstreamStorageUrls(text, upstreamOrigin, localOrigin) {
  if (!upstreamOrigin || !localOrigin) {
    return text
  }
  const from = `${upstreamOrigin.replace(/\/$/, '')}${PUBLIC_STORAGE_PREFIX}`
  if (!text.includes(from)) {
    return text
  }
  const to = `${localOrigin.replace(/\/$/, '')}${PUBLIC_STORAGE_PREFIX}`
  return text.replaceAll(from, to)
}

/** Return a tiny, valid local response for a public Storage path without hitting upstream. */
export function stubStorageObject(storagePath) {
  const clean = storagePath.split('?')[0].toLowerCase()
  if (
    clean.startsWith('product-videos/') ||
    clean.endsWith('.mp4') ||
    clean.endsWith('.webm') ||
    clean.endsWith('.mov')
  ) {
    return { status: 204, contentType: 'video/mp4', body: Buffer.alloc(0) }
  }
  if (clean.startsWith('product-content/') || clean.endsWith('.pdf')) {
    return { status: 200, contentType: 'application/pdf', body: STUB_PDF }
  }
  return { status: 200, contentType: 'image/svg+xml', body: STUB_SVG }
}

/** Parse a single byte range header ("bytes=start-end") against total length. */
export function parseByteRange(rangeHeader, totalLength) {
  if (!rangeHeader || totalLength <= 0) {
    return null
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim())
  if (!match) {
    return null
  }
  const [, rawStart, rawEnd] = match
  if (rawStart === '' && rawEnd === '') {
    return null
  }
  let start
  let end
  if (rawStart === '') {
    const suffix = Number(rawEnd)
    if (!Number.isFinite(suffix) || suffix <= 0) {
      return null
    }
    start = Math.max(0, totalLength - suffix)
    end = totalLength - 1
  } else {
    start = Number(rawStart)
    end = rawEnd === '' ? totalLength - 1 : Math.min(Number(rawEnd), totalLength - 1)
  }
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start > end ||
    start >= totalLength
  ) {
    return { unsatisfiable: true }
  }
  return { start, end }
}

/** Build HTTP status, headers, and body slice for a full or Range response. */
export function formatStorageResponse(entry, { method = 'GET', rangeHeader } = {}) {
  const baseHeaders = {
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=31536000',
    'Content-Type': entry.contentType || 'application/octet-stream',
  }
  if (entry.status !== 200 || entry.body.length === 0) {
    return {
      status: entry.status,
      headers: { ...baseHeaders, 'Content-Length': String(entry.body.length) },
      body: method === 'HEAD' ? Buffer.alloc(0) : entry.body,
    }
  }
  const range = parseByteRange(rangeHeader, entry.body.length)
  if (range?.unsatisfiable) {
    return {
      status: 416,
      headers: {
        ...baseHeaders,
        'Content-Range': `bytes */${entry.body.length}`,
        'Content-Length': '0',
      },
      body: Buffer.alloc(0),
    }
  }
  if (range) {
    const slice = entry.body.subarray(range.start, range.end + 1)
    return {
      status: 206,
      headers: {
        ...baseHeaders,
        'Content-Range': `bytes ${range.start}-${range.end}/${entry.body.length}`,
        'Content-Length': String(slice.length),
      },
      body: method === 'HEAD' ? Buffer.alloc(0) : slice,
    }
  }
  return {
    status: 200,
    headers: { ...baseHeaders, 'Content-Length': String(entry.body.length) },
    body: method === 'HEAD' ? Buffer.alloc(0) : entry.body,
  }
}

function cacheFiles(cacheDir, key) {
  const hash = crypto.createHash('sha256').update(key).digest('hex')
  return {
    data: path.join(cacheDir, `${hash}.bin`),
    meta: path.join(cacheDir, `${hash}.json`),
  }
}

function readCached(cacheDir, key) {
  const files = cacheFiles(cacheDir, key)
  try {
    const meta = JSON.parse(fs.readFileSync(files.meta, 'utf8'))
    const body = fs.readFileSync(files.data)
    return { status: meta.status ?? 200, contentType: meta.contentType, body, hit: true }
  } catch {
    return null
  }
}

function writeCached(cacheDir, key, entry) {
  fs.mkdirSync(cacheDir, { recursive: true })
  const files = cacheFiles(cacheDir, key)
  const suffix = `.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  const tmpData = `${files.data}${suffix}`
  const tmpMeta = `${files.meta}${suffix}`
  fs.writeFileSync(tmpData, entry.body)
  fs.renameSync(tmpData, files.data)
  fs.writeFileSync(
    tmpMeta,
    JSON.stringify({ status: entry.status, contentType: entry.contentType, key }),
  )
  fs.renameSync(tmpMeta, files.meta)
}

/**
 * Create a disk-backed (or stub) loader for `/storage/v1/object/public/<path>`.
 * Concurrent misses for the same key share a single upstream fetch.
 */
export function createStorageProxy({
  upstreamOrigin,
  cacheDir = defaultCacheDir(),
  mode = storageMode(),
  fetchImpl = fetch,
} = {}) {
  const inFlight = new Map()
  const upstream = upstreamOrigin ? upstreamOrigin.replace(/\/$/, '') : ''

  async function load(storagePath, { upstreamUrl } = {}) {
    if (mode === 'stub' || (!upstream && !upstreamUrl)) {
      return { ...stubStorageObject(storagePath), hit: false, stubbed: true }
    }
    const targetUrl = upstreamUrl || `${upstream}${PUBLIC_STORAGE_PREFIX}${storagePath}`
    const key = `${new URL(targetUrl).origin}${PUBLIC_STORAGE_PREFIX}${storagePath}`
    const cached = readCached(cacheDir, key)
    if (cached) {
      return cached
    }
    let pending = inFlight.get(key)
    if (!pending) {
      pending = (async () => {
        const response = await fetchImpl(targetUrl, { method: 'GET' })
        const body = Buffer.from(await response.arrayBuffer())
        const entry = {
          status: response.status,
          contentType: response.headers.get('content-type') || 'application/octet-stream',
          body,
          hit: false,
        }
        if (response.status >= 200 && response.status < 300) {
          try {
            writeCached(cacheDir, key, entry)
          } catch {
            // Disk cache failure should not break the response.
          }
        }
        return entry
      })().finally(() => {
        inFlight.delete(key)
      })
      inFlight.set(key, pending)
    }
    return pending
  }

  return { load, cacheDir, mode }
}

/**
 * Intercept Playwright requests to `*.supabase.co/storage/v1/object/public/**`
 * and serve them from the local disk cache (or local stubs) so remote perf runs
 * do not burn Supabase Cached Egress. Opt out with `PERF_LIVE_STORAGE=1`.
 */
export async function attachPlaywrightStorageGuard(
  context,
  {
    mode = storageMode(),
    cacheDir = defaultCacheDir(),
    live = process.env.PERF_LIVE_STORAGE === '1',
    fetchImpl = fetch,
  } = {},
) {
  if (live) {
    return
  }
  const proxy = createStorageProxy({ mode, cacheDir, fetchImpl })
  await context.route(`**/*.supabase.co${PUBLIC_STORAGE_PREFIX}**`, async (route) => {
    const request = route.request()
    const method = request.method()
    if (method !== 'GET' && method !== 'HEAD') {
      await route.continue()
      return
    }
    const url = new URL(request.url())
    const storagePath = url.pathname.slice(PUBLIC_STORAGE_PREFIX.length)
    const entry = await proxy.load(storagePath, { upstreamUrl: request.url() })
    const formatted = formatStorageResponse(entry, {
      method,
      rangeHeader: request.headers().range,
    })
    await route.fulfill({
      status: formatted.status,
      headers: formatted.headers,
      body: formatted.body,
    })
  })
}
