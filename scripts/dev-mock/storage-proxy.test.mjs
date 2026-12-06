import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'bun:test'
import {
  attachPlaywrightStorageGuard,
  createStorageProxy,
  formatStorageResponse,
  parseByteRange,
  rewriteUpstreamStorageUrls,
  stubStorageObject,
} from './storage-proxy.mjs'

const tempDirs = []
function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sanyi-storage-proxy-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true })
  }
})

describe('rewriteUpstreamStorageUrls', () => {
  it('rewrites only upstream public storage URLs to the local mock origin', () => {
    const payload = JSON.stringify({
      hero: [
        { src: 'https://proj.supabase.co/storage/v1/object/public/product-videos/site/hero/a.mp4' },
        { src: 'https://youtu.be/abc123' },
      ],
      image: 'https://proj.supabase.co/storage/v1/object/public/product-images/products/A/1.png',
    })
    const rewritten = rewriteUpstreamStorageUrls(
      payload,
      'https://proj.supabase.co/',
      'http://127.0.0.1:8081',
    )
    expect(rewritten).toContain(
      'http://127.0.0.1:8081/storage/v1/object/public/product-videos/site/hero/a.mp4',
    )
    expect(rewritten).toContain(
      'http://127.0.0.1:8081/storage/v1/object/public/product-images/products/A/1.png',
    )
    expect(rewritten).toContain('https://youtu.be/abc123')
    expect(rewritten).not.toContain('https://proj.supabase.co/storage/v1/object/public/')
  })
})

describe('stubStorageObject', () => {
  it('returns 204 for videos, PDF stub for documents, and SVG stub for images', () => {
    expect(stubStorageObject('product-videos/site/hero/a.mp4').status).toBe(204)
    const pdf = stubStorageObject('product-content/products/A/manual.pdf')
    expect(pdf.status).toBe(200)
    expect(pdf.contentType).toBe('application/pdf')
    expect(pdf.body.toString('utf8')).toContain('%PDF-1.4')
    const img = stubStorageObject('product-images/products/A/1.png/optimized-v1/card.webp')
    expect(img.status).toBe(200)
    expect(img.contentType).toBe('image/svg+xml')
    expect(img.body.toString('utf8')).toContain('<svg')
  })
})

describe('parseByteRange & formatStorageResponse', () => {
  it('slices 206 partial content ranges and handles unsatisfiable ranges', () => {
    const body = Buffer.from('0123456789')
    expect(parseByteRange('bytes=0-3', 10)).toEqual({ start: 0, end: 3 })
    expect(parseByteRange('bytes=6-', 10)).toEqual({ start: 6, end: 9 })
    expect(parseByteRange('bytes=-4', 10)).toEqual({ start: 6, end: 9 })

    const partial = formatStorageResponse(
      { status: 200, contentType: 'video/mp4', body },
      { method: 'GET', rangeHeader: 'bytes=2-5' },
    )
    expect(partial.status).toBe(206)
    expect(partial.headers['Content-Range']).toBe('bytes 2-5/10')
    expect(partial.headers['Content-Length']).toBe('4')
    expect(partial.body.toString('utf8')).toBe('2345')

    const bad = formatStorageResponse(
      { status: 200, contentType: 'video/mp4', body },
      { method: 'GET', rangeHeader: 'bytes=20-30' },
    )
    expect(bad.status).toBe(416)
    expect(bad.headers['Content-Range']).toBe('bytes */10')
  })
})

describe('createStorageProxy', () => {
  it('fetches upstream once, deduplicates concurrent misses, and serves subsequent reads from disk', async () => {
    const cacheDir = makeTempDir()
    let calls = 0
    const fetchImpl = async () => {
      calls += 1
      return new Response(Buffer.from('hello-video'), {
        status: 200,
        headers: { 'content-type': 'video/mp4' },
      })
    }

    const proxyA = createStorageProxy({
      upstreamOrigin: 'https://proj.supabase.co',
      cacheDir,
      mode: 'cache',
      fetchImpl,
    })
    const [first, concurrent] = await Promise.all([
      proxyA.load('product-videos/site/hero/demo.mp4'),
      proxyA.load('product-videos/site/hero/demo.mp4'),
    ])
    expect(calls).toBe(1)
    expect(first.body.toString('utf8')).toBe('hello-video')
    expect(concurrent.body.toString('utf8')).toBe('hello-video')

    // A fresh proxy instance (simulating another worktree or restart) hits disk with 0 fetches.
    const proxyB = createStorageProxy({
      upstreamOrigin: 'https://proj.supabase.co',
      cacheDir,
      mode: 'cache',
      fetchImpl: async () => {
        throw new Error('should not hit upstream on disk cache hit')
      },
    })
    const cached = await proxyB.load('product-videos/site/hero/demo.mp4')
    expect(cached.hit).toBe(true)
    expect(cached.body.toString('utf8')).toBe('hello-video')
    expect(cached.contentType).toBe('video/mp4')
  })

  it('never calls upstream in stub mode', async () => {
    const proxy = createStorageProxy({
      upstreamOrigin: 'https://proj.supabase.co',
      cacheDir: makeTempDir(),
      mode: 'stub',
      fetchImpl: async () => {
        throw new Error('stub mode must not fetch upstream')
      },
    })
    const res = await proxy.load('product-videos/site/hero/demo.mp4')
    expect(res.status).toBe(204)
    expect(res.stubbed).toBe(true)
  })
})

describe('attachPlaywrightStorageGuard', () => {
  it('intercepts *.supabase.co public storage requests and fulfills from local cache/stub', async () => {
    let handler
    const context = {
      route: async (_pattern, fn) => {
        handler = fn
      },
    }
    await attachPlaywrightStorageGuard(context, {
      mode: 'stub',
      cacheDir: makeTempDir(),
      live: false,
    })
    let fulfilled
    await handler({
      request: () => ({
        method: () => 'GET',
        url: () =>
          'https://yxldaywdnpzpfeftctpr.supabase.co/storage/v1/object/public/product-videos/site/hero/a.mp4',
        headers: () => ({}),
      }),
      fulfill: async (response) => {
        fulfilled = response
      },
      continue: async () => {
        throw new Error('should not continue GET storage request')
      },
    })
    expect(fulfilled.status).toBe(204)
  })
})
