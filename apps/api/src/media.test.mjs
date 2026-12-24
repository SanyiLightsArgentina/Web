import { describe, expect, it, vi } from 'bun:test'
import { serveMedia } from './media.js'

function createBucket(files = {}) {
  const head = vi.fn(async (key) => {
    const file = files[key]
    if (!file) {
      return null
    }
    return {
      size: file.bytes.length,
      etag: file.etag,
      httpEtag: `"${file.etag}"`,
      writeHttpMetadata(headers) {
        headers.set('Content-Type', file.contentType)
      },
    }
  })

  const get = vi.fn(async (key, options = {}) => {
    const file = files[key]
    if (!file) {
      return null
    }
    const base = {
      size: file.bytes.length,
      etag: file.etag,
      httpEtag: `"${file.etag}"`,
      writeHttpMetadata(headers) {
        headers.set('Content-Type', file.contentType)
      },
    }
    if (options.onlyIf?.etagMatches) {
      const wanted = options.onlyIf.etagMatches.replaceAll('"', '')
      if (wanted !== file.etag) {
        return base
      }
    }
    let slice = file.bytes
    if (options.range) {
      if ('suffix' in options.range) {
        const start = Math.max(0, file.bytes.length - options.range.suffix)
        slice = file.bytes.subarray(start)
      } else {
        const start = options.range.offset ?? 0
        const end =
          options.range.length !== undefined ? start + options.range.length : file.bytes.length
        slice = file.bytes.subarray(start, end)
      }
    }
    return {
      ...base,
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(slice)
          controller.close()
        },
      }),
    }
  })

  return { head, get }
}

function createMemoryCache() {
  const entries = new Map()
  return {
    match: vi.fn(async (request) => {
      const hit = entries.get(request.url)
      if (!hit || request.headers.get('Range')) {
        return undefined
      }
      return hit.clone()
    }),
    put: vi.fn(async (request, response) => {
      entries.set(request.url, response.clone())
    }),
  }
}

describe('Cloudflare Worker media serving', () => {
  const sample = {
    'products/demo.webp': {
      bytes: new TextEncoder().encode('0123456789'),
      etag: 'abc123',
      contentType: 'image/webp',
    },
  }

  it('populates the edge cache on miss and skips R2 on subsequent GET and HEAD requests', async () => {
    const bucket = createBucket(sample)
    const cache = createMemoryCache()
    const pending = []
    const waitUntil = (promise) => pending.push(promise)

    const first = await serveMedia(
      new Request('https://media.sanyilights.com.ar/media/products/demo.webp'),
      bucket,
      { cache, waitUntil },
    )
    expect(first.status).toBe(200)
    expect(await first.text()).toBe('0123456789')
    expect(first.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
    await Promise.all(pending)
    expect(bucket.get).toHaveBeenCalledTimes(1)
    expect(cache.put).toHaveBeenCalledTimes(1)

    const second = await serveMedia(
      new Request('https://media.sanyilights.com.ar/media/products/demo.webp'),
      bucket,
      { cache, waitUntil },
    )
    expect(second.status).toBe(200)
    expect(await second.text()).toBe('0123456789')
    // Must allow downstream middleware (such as Hono CORS) to attach headers.
    second.headers.set('Access-Control-Allow-Origin', 'https://sanyilights.com.ar')
    expect(second.headers.get('Access-Control-Allow-Origin')).toBe('https://sanyilights.com.ar')

    const head = await serveMedia(
      new Request('https://media.sanyilights.com.ar/media/products/demo.webp', { method: 'HEAD' }),
      bucket,
      { cache, waitUntil },
    )
    expect(head.status).toBe(200)
    expect(head.body).toBeNull()
    expect(bucket.get).toHaveBeenCalledTimes(1)
    expect(bucket.head).toHaveBeenCalledTimes(0)
  })

  it('serves byte Range requests in a single R2 get without an extra head round-trip', async () => {
    const bucket = createBucket(sample)
    const cache = createMemoryCache()

    const response = await serveMedia(
      new Request('https://media.sanyilights.com.ar/media/products/demo.webp', {
        headers: { Range: 'bytes=2-5' },
      }),
      bucket,
      { cache },
    )
    expect(response.status).toBe(206)
    expect(response.headers.get('Content-Range')).toBe('bytes 2-5/10')
    expect(response.headers.get('Content-Length')).toBe('4')
    expect(await response.text()).toBe('2345')
    expect(bucket.head).toHaveBeenCalledTimes(0)
    expect(bucket.get).toHaveBeenCalledTimes(1)
  })

  it('stores the whole object after a Range miss, once for concurrent ranges', async () => {
    const bucket = createBucket(sample)
    const cache = createMemoryCache()
    const pending = []
    const url = 'https://media.sanyilights.com.ar/media/products/demo.webp'
    const range = (value) =>
      serveMedia(new Request(url, { headers: { Range: value } }), bucket, {
        cache,
        waitUntil: (promise) => pending.push(promise),
      })

    const [first, second] = await Promise.all([range('bytes=0-'), range('bytes=4-5')])
    expect(first.status).toBe(206)
    expect(await first.text()).toBe('0123456789')
    expect(await second.text()).toBe('45')
    await Promise.all(pending)
    expect(cache.put).toHaveBeenCalledTimes(1)

    const stored = await cache.match(new Request(url))
    expect(stored.status).toBe(200)
    expect(stored.headers.get('Content-Range')).toBeNull()
    expect(stored.headers.get('Content-Length')).toBe('10')
    expect(await stored.text()).toBe('0123456789')
  })

  it('honors If-Range mismatches by returning the full object and returns 416 for unsatisfiable ranges', async () => {
    const bucket = createBucket(sample)
    const cache = createMemoryCache()

    const mismatch = await serveMedia(
      new Request('https://media.sanyilights.com.ar/media/products/demo.webp', {
        headers: { Range: 'bytes=0-1', 'If-Range': '"stale"' },
      }),
      bucket,
      { cache },
    )
    expect(mismatch.status).toBe(200)
    expect(await mismatch.text()).toBe('0123456789')

    const outOfBounds = await serveMedia(
      new Request('https://media.sanyilights.com.ar/media/products/demo.webp', {
        headers: { Range: 'bytes=50-60' },
      }),
      bucket,
      { cache },
    )
    expect(outOfBounds.status).toBe(416)
    expect(outOfBounds.headers.get('Content-Range')).toBe('bytes */10')
  })
})
