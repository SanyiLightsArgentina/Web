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

export async function serveMedia(request, bucket) {
  const headers = new Headers()
  const { method } = request
  const { pathname } = new URL(request.url)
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
