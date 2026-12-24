import { describe, expect, it, vi } from 'bun:test'
import { handleMediaWrite, isManagedMediaKey, parseMediaWriteTarget } from './media-write.js'

const admin = { id: 'u1', username: 'admin', role: 'admin' }

function createBucket() {
  return { put: vi.fn(async () => {}), delete: vi.fn(async () => {}) }
}

const authorizeAdmin = async () => admin

function writeRequest(method, path, { headers = {}, body } = {}) {
  return new Request(`https://api.example.com${path}`, {
    method,
    headers,
    body,
  })
}

describe('parseMediaWriteTarget', () => {
  it('maps /media/<bucket>/<path> to the namespaced R2 key', () => {
    expect(
      parseMediaWriteTarget('/media/product-images/products/M/optimized-v1/card.webp'),
    ).toEqual({
      bucket: 'product-images',
      key: 'product-images/products/M/optimized-v1/card.webp',
      path: 'products/M/optimized-v1/card.webp',
    })
    expect(parseMediaWriteTarget('/media/product-videos/site/hero/x.mp4')?.key).toBe(
      'product-videos/site/hero/x.mp4',
    )
  })

  it('rejects unknown buckets, traversal, empty segments and bad escapes', () => {
    for (const path of [
      '/media/other-bucket/products/x.webp',
      '/media/product-images/products/../secret.webp',
      '/media/product-images/products/%2e%2e/secret.webp',
      '/media/product-images//products/x.webp',
      '/media/product-images/',
      '/media/product-images/%ZZ',
      '/media/',
      '/other/product-images/products/x.webp',
    ]) {
      expect(parseMediaWriteTarget(path)).toBeNull()
    }
  })

  it('only allows the namespaces the panel uploads to per bucket', () => {
    expect(isManagedMediaKey('product-images', 'products/M/a.webp')).toBe(true)
    expect(isManagedMediaKey('product-content', 'products/M/content/documents/a.pdf')).toBe(true)
    expect(isManagedMediaKey('product-videos', 'site/videos/a.mp4')).toBe(true)
    expect(isManagedMediaKey('product-images', 'clients/c1/a.png')).toBe(true)
    expect(isManagedMediaKey('product-images', 'price-list/a.webp')).toBe(true)
    expect(isManagedMediaKey('product-videos', 'clients/c1/a.png')).toBe(false)
    expect(isManagedMediaKey('product-images', 'site/hero/a.mp4')).toBe(false)
    expect(isManagedMediaKey('product-images', 'misc/a.webp')).toBe(false)
  })
})

describe('handleMediaWrite', () => {
  it('requires an authorized admin before touching the bucket', async () => {
    const bucket = createBucket()
    const response = await handleMediaWrite(
      writeRequest('PUT', '/media/product-images/products/M/a.webp', { body: 'x' }),
      bucket,
      { authorize: async () => null },
    )
    expect(response.status).toBe(401)
    expect(bucket.put).not.toHaveBeenCalled()
    expect(bucket.delete).not.toHaveBeenCalled()
  })

  it('stores an upload with its content type and cache lifetime', async () => {
    const bucket = createBucket()
    const response = await handleMediaWrite(
      writeRequest('PUT', '/media/product-images/products/M/a.webp', {
        headers: { 'Content-Type': 'image/webp', 'X-Cache-Control': '31536000' },
        body: new Blob(['webp-bytes']),
      }),
      bucket,
      { authorize: authorizeAdmin },
    )
    expect(response.status).toBe(201)
    expect(bucket.put).toHaveBeenCalledTimes(1)
    const [key, , options] = bucket.put.mock.calls[0]
    expect(key).toBe('product-images/products/M/a.webp')
    expect(options.httpMetadata).toEqual({
      contentType: 'image/webp',
      cacheControl: 'public, max-age=31536000, immutable',
    })
  })

  it('defaults the cache lifetime and content type when headers are missing', async () => {
    const bucket = createBucket()
    await handleMediaWrite(
      writeRequest('PUT', '/media/product-videos/products/M/videos/a.mp4', {
        body: new Blob(['mp4']),
      }),
      bucket,
      { authorize: authorizeAdmin },
    )
    expect(bucket.put.mock.calls[0][2].httpMetadata).toEqual({
      contentType: 'application/octet-stream',
      cacheControl: 'public, max-age=3600, immutable',
    })
  })

  it('rejects unmanaged namespaces and empty uploads', async () => {
    const bucket = createBucket()
    expect(
      (
        await handleMediaWrite(
          writeRequest('PUT', '/media/product-images/misc/a.webp', { body: 'x' }),
          bucket,
          { authorize: authorizeAdmin },
        )
      ).status,
    ).toBe(400)
    expect(
      (
        await handleMediaWrite(
          writeRequest('PUT', '/media/product-images/products/M/a.webp'),
          bucket,
          { authorize: authorizeAdmin },
        )
      ).status,
    ).toBe(400)
    expect(bucket.put).not.toHaveBeenCalled()
  })

  it('deletes the namespaced key', async () => {
    const bucket = createBucket()
    const response = await handleMediaWrite(
      writeRequest('DELETE', '/media/product-content/products/M/content/documents/a.pdf'),
      bucket,
      { authorize: authorizeAdmin },
    )
    expect(response.status).toBe(204)
    expect(bucket.delete).toHaveBeenCalledWith('product-content/products/M/content/documents/a.pdf')
  })
})

describe('worker media write routes', () => {
  it('rejects writes without a panel session', async () => {
    const { default: app } = await import('./worker.js')
    const bucket = createBucket()
    const response = await app.fetch(
      new Request('https://api.example.com/media/product-images/products/M/a.webp', {
        method: 'PUT',
        body: 'x',
      }),
      { MEDIA: bucket, SESSION_SECRET: 'secret' },
    )
    expect(response.status).toBe(401)
    expect(bucket.put).not.toHaveBeenCalled()
  })

  it('answers CORS preflight for authenticated writes from the storefront origin', async () => {
    const { default: app } = await import('./worker.js')
    const request = new Request('https://api.example.com/media/product-images/products/M/a.webp', {
      method: 'OPTIONS',
    })
    // Happy DOM (the bun test preload) drops init headers on OPTIONS requests.
    request.headers.set('Origin', 'https://sanyilights.com.ar')
    request.headers.set('Access-Control-Request-Method', 'PUT')
    request.headers.set(
      'Access-Control-Request-Headers',
      'authorization, content-type, x-cache-control',
    )
    const preflight = await app.fetch(request, { MEDIA: createBucket() })
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('https://sanyilights.com.ar')
    expect(preflight.headers.get('Access-Control-Allow-Methods')).toContain('PUT')
    expect(preflight.headers.get('Access-Control-Allow-Headers')).toContain('X-Cache-Control')
  })
})
