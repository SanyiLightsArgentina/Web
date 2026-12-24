function parseR2Range(value) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value)
  if (!match) {
    return null
  }
  const [, start, end] = match
  if (!start && !end) {
    return null
  }
  if (!start) {
    const suffix = Number(end)
    return suffix > 0 ? { suffix } : null
  }
  const offset = Number(start)
  if (!end) {
    return { offset }
  }
  const last = Number(end)
  return offset <= last ? { offset, length: last - offset + 1 } : null
}

function byteRange(value, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value)
  if (!match || size === 0) {
    return null
  }
  const [, start, end] = match
  if (!start && !end) {
    return null
  }
  if (!start) {
    const length = Math.min(Number(end), size)
    return length > 0 ? { offset: size - length, length } : null
  }
  const offset = Number(start)
  const last = end ? Math.min(Number(end), size - 1) : size - 1
  return offset <= last ? { offset, length: last - offset + 1 } : null
}

function defaultCache() {
  return typeof caches !== 'undefined' ? caches.default : undefined
}

const CACHE_CONTROL = 'public, max-age=31536000, immutable'
// The fill runs after the response, where Workers allow about 30 s more.
const MAX_FILL_BYTES = 100_000_000
const filling = new Set()

function objectHeaders(object, headers = new Headers()) {
  object.writeHttpMetadata(headers)
  headers.set('Cache-Control', CACHE_CONTROL)
  headers.set('Accept-Ranges', 'bytes')
  headers.set('ETag', object.httpEtag)
  headers.set('Content-Length', String(object.size))
  headers.set('X-Content-Type-Options', 'nosniff')
  return headers
}

/**
 * Browsers only ask for video in ranges and the cache only stores full
 * responses, so a range miss stores the whole object. The cache then answers
 * ranges itself. One fill per object at a time: a player sends several ranges.
 */
async function fillCache(cache, cacheKey, bucket, key) {
  if (filling.has(cacheKey.url)) {
    return
  }
  filling.add(cacheKey.url)
  try {
    const object = await bucket.get(key)
    if (object) {
      await cache.put(cacheKey, new Response(object.body, { headers: objectHeaders(object) }))
    }
  } finally {
    filling.delete(cacheKey.url)
  }
}

export async function serveMedia(request, bucket, { cache = defaultCache(), waitUntil } = {}) {
  const headers = new Headers()
  const { method } = request
  const url = new URL(request.url)
  const { pathname } = url
  let key
  try {
    key = decodeURIComponent(pathname.slice('/media/'.length))
  } catch {
    return new Response(null, { status: 400, headers })
  }
  if (!key) {
    return new Response(null, { status: 404, headers })
  }

  const rangeHeader = method === 'GET' ? request.headers.get('Range') : null
  const cacheKey = new Request(url.href, { method: 'GET' })
  if (cache) {
    const cached = await cache.match(rangeHeader ? request : cacheKey)
    if (cached) {
      // Wrap in a fresh Response so downstream CORS middleware can add headers.
      return new Response(method === 'HEAD' ? null : cached.body, {
        status: cached.status,
        headers: cached.headers,
      })
    }
  }

  let range
  let object
  if (rangeHeader) {
    const validator = request.headers.get('If-Range')
    const r2Range = parseR2Range(rangeHeader)
    if (!r2Range) {
      const metadata = await bucket.head(key)
      if (!metadata) {
        return new Response(null, { status: 404, headers })
      }
      if (!validator || validator === metadata.httpEtag) {
        headers.set('Content-Range', `bytes */${metadata.size}`)
        return new Response(null, { status: 416, headers })
      }
    } else {
      const getOptions = validator
        ? { range: r2Range, onlyIf: { etagMatches: validator } }
        : { range: r2Range }
      object = await bucket.get(key, getOptions)
      if (!object) {
        return new Response(null, { status: 404, headers })
      }
      if ('body' in object) {
        range = byteRange(rangeHeader, object.size)
        if (!range) {
          await object.body?.cancel?.()
          headers.set('Content-Range', `bytes */${object.size}`)
          return new Response(null, { status: 416, headers })
        }
      }
    }
  }
  if (!range || (object && !('body' in object))) {
    range = undefined
    object = method === 'HEAD' ? await bucket.head(key) : await bucket.get(key)
  }
  if (!object) {
    return new Response(null, { status: 404, headers })
  }

  objectHeaders(object, headers)
  if (range) {
    const { offset, length } = range
    headers.set('Content-Length', String(length))
    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${object.size}`)
  }
  const response = new Response(object.body ?? null, { status: range ? 206 : 200, headers })
  if (cache && method === 'GET' && !range) {
    const put = cache.put(cacheKey, response.clone())
    if (waitUntil) {
      waitUntil(put)
    } else {
      await put
    }
  }
  if (cache && waitUntil && range && object.size <= MAX_FILL_BYTES) {
    waitUntil(fillCache(cache, cacheKey, bucket, key))
  }
  return response
}
