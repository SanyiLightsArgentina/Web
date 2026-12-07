const MEDIA_PREFIX = '/media/'
const ALLOWED_ORIGIN =
  /^https:\/\/(?:sanyilights\.com\.ar|sanyilights(?:-[a-z0-9]+)*-husseymarcos\.vercel\.app)$/

function mediaHeaders(request) {
  const headers = new Headers({ Vary: 'Origin', 'Cache-Control': 'no-store' })
  const origin = request.headers.get('Origin')
  if (origin && ALLOWED_ORIGIN.test(origin)) {
    headers.set('Access-Control-Allow-Origin', origin)
    headers.set('Access-Control-Expose-Headers', 'Accept-Ranges, Content-Range, ETag')
  }
  return headers
}

function byteRange(value, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value)
  if (!match || size === 0) {
    return null
  }
  const [, start, end] = match
  if (!start) {
    const length = Math.min(Number(end), size)
    return length > 0 ? { offset: size - length, length } : null
  }
  const offset = Number(start)
  const last = end ? Math.min(Number(end), size - 1) : size - 1
  return offset <= last ? { offset, length: last - offset + 1 } : null
}

async function serveMedia(request, bucket, path) {
  const headers = mediaHeaders(request)
  const { method } = request
  if (method === 'OPTIONS') {
    headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
    headers.set('Access-Control-Allow-Headers', 'Range, If-Range')
    return new Response(null, { status: 204, headers })
  }
  if (method !== 'GET' && method !== 'HEAD') {
    headers.set('Allow', 'GET, HEAD, OPTIONS')
    return new Response(null, { status: 405, headers })
  }

  let key
  try {
    key = decodeURIComponent(path.slice(MEDIA_PREFIX.length))
  } catch {
    return new Response(null, { status: 400, headers })
  }
  if (!key) {
    return new Response(null, { status: 404, headers })
  }

  const rangeHeader = method === 'GET' ? request.headers.get('Range') : null
  let range
  let object
  if (rangeHeader) {
    const metadata = await bucket.head(key)
    if (!metadata) {
      return new Response(null, { status: 404, headers })
    }
    const validator = request.headers.get('If-Range')
    if (!validator || validator === metadata.httpEtag) {
      range = byteRange(rangeHeader, metadata.size)
      if (!range) {
        headers.set('Content-Range', `bytes */${metadata.size}`)
        return new Response(null, { status: 416, headers })
      }
      object = await bucket.get(key, { range, onlyIf: { etagMatches: metadata.etag } })
    }
  }
  if (!range || (object && !('body' in object))) {
    range = undefined
    object = method === 'HEAD' ? await bucket.head(key) : await bucket.get(key)
  }
  if (!object) {
    return new Response(null, { status: 404, headers })
  }

  object.writeHttpMetadata(headers)
  headers.set('Cache-Control', 'public, max-age=31536000, immutable')
  headers.set('Accept-Ranges', 'bytes')
  headers.set('ETag', object.httpEtag)
  headers.set('Content-Length', String(range?.length ?? object.size))
  headers.set('X-Content-Type-Options', 'nosniff')
  if (range) {
    const { offset, length } = range
    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${object.size}`)
  }
  return new Response(object.body ?? null, { status: range ? 206 : 200, headers })
}

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (pathname === '/health' && request.method === 'GET') {
      return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
    }
    if (pathname.startsWith(MEDIA_PREFIX)) {
      return serveMedia(request, env.MEDIA, pathname)
    }
    return new Response(null, { status: 404 })
  },
}
