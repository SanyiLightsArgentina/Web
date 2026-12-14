// Authenticated media writes (#102). Public reads stay in media.js under
// GET /media/<bucket>/<path>; PUT and DELETE on the same shape write to R2
// and require an authorized panel admin (see media-auth.js during the
// Supabase transition). Only objects in the namespaces the panel uploads to
// (mediaDestination in src/lib/media.ts) may be written or retired.

export const MEDIA_BUCKETS = ['product-images', 'product-videos', 'product-content']

function jsonError(status, error) {
  return Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** Whether an object lives in a namespace this site uploads to; mirrors isManagedMediaObject. */
export function isManagedMediaKey(bucket, path) {
  if (path.startsWith('products/')) {
    return MEDIA_BUCKETS.includes(bucket)
  }
  if (path.startsWith('site/')) {
    return bucket === 'product-videos'
  }
  if (path.startsWith('clients/') || path.startsWith('price-list/')) {
    return bucket === 'product-images'
  }
  return false
}

/** Parse `/media/<bucket>/<path>` into an R2 key, or null when the shape is not writable media. */
export function parseMediaWriteTarget(pathname) {
  if (!pathname.startsWith('/media/')) {
    return null
  }
  let decoded
  try {
    decoded = decodeURIComponent(pathname.slice('/media/'.length))
  } catch {
    return null
  }
  const separator = decoded.indexOf('/')
  if (separator <= 0) {
    return null
  }
  const bucket = decoded.slice(0, separator)
  const path = decoded.slice(separator + 1)
  if (
    !MEDIA_BUCKETS.includes(bucket) ||
    !path ||
    path.includes('\\') ||
    path.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
  ) {
    return null
  }
  return { bucket, key: `${bucket}/${path}`, path }
}

function cacheControlSeconds(request) {
  const raw = request.headers.get('X-Cache-Control') ?? ''
  const seconds = Number(raw)
  return Number.isInteger(seconds) && seconds > 0 ? seconds : 3600
}

export async function handleMediaWrite(request, bucketBinding, { authorize }) {
  const user = await authorize(request)
  if (!user) {
    return jsonError(401, 'Admin session required')
  }
  const target = parseMediaWriteTarget(new URL(request.url).pathname)
  if (!target || !isManagedMediaKey(target.bucket, target.path)) {
    return jsonError(400, 'Invalid media path')
  }
  if (request.method === 'PUT') {
    if (!request.body) {
      return jsonError(400, 'Empty upload')
    }
    const contentType = request.headers.get('Content-Type') || 'application/octet-stream'
    const seconds = cacheControlSeconds(request)
    await bucketBinding.put(target.key, request.body, {
      httpMetadata: {
        contentType,
        cacheControl: `public, max-age=${seconds}, immutable`,
      },
    })
    return new Response(null, { status: 201, headers: { 'Cache-Control': 'no-store' } })
  }
  if (request.method === 'DELETE') {
    await bucketBinding.delete(target.key)
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
  }
  return jsonError(405, 'Method not allowed')
}
