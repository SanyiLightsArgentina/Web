import { describe, expect, it } from 'bun:test'
import { compareMediaObjects, parseArgs, publicObjectUrl, r2ObjectKey } from './media-to-r2.mjs'

describe('Storage to R2 sync planning (#102)', () => {
  it('namespaces R2 keys by bucket and encodes public URLs per segment', () => {
    expect(r2ObjectKey('product-images', 'products/A/x.webp')).toBe(
      'product-images/products/A/x.webp',
    )
    expect(
      publicObjectUrl('https://proj.supabase.co/', 'product-images', 'products/Foto Ñ/x.webp'),
    ).toBe(
      'https://proj.supabase.co/storage/v1/object/public/product-images/products/Foto%20%C3%91/x.webp',
    )
  })

  it('defaults to production and maps staging to its bucket', () => {
    expect(parseArgs([])).toMatchObject({
      env: 'production',
      r2Bucket: 'sanyi-media',
      dryRun: false,
    })
    expect(parseArgs(['--env', 'staging', '--dry-run'])).toMatchObject({
      env: 'staging',
      r2Bucket: 'sanyi-media-staging',
      dryRun: true,
    })
    expect(parseArgs(['--r2-bucket', 'custom']).r2Bucket).toBe('custom')
    expect(() => parseArgs(['--env', 'qa'])).toThrow(/staging or production/)
    expect(() => parseArgs(['--wat'])).toThrow(/Unknown argument/)
  })

  it('reports missing, resized and extra objects without hiding drift', () => {
    const source = [
      { key: 'product-images/a.webp', size: 10 },
      { key: 'product-videos/b.mp4', size: 20 },
      { key: 'product-content/c.pdf', size: null },
    ]
    const target = [
      { key: 'product-images/a.webp', size: 10 },
      { key: 'product-videos/b.mp4', size: 21 },
      { key: 'product-images/leftover.webp', size: 1 },
    ]
    expect(compareMediaObjects(source, target)).toEqual({
      missing: ['product-content/c.pdf'],
      sizeMismatch: [{ key: 'product-videos/b.mp4', sourceSize: 20, targetSize: 21 }],
      extra: ['product-images/leftover.webp'],
    })
    expect(compareMediaObjects(source, source)).toEqual({
      missing: [],
      sizeMismatch: [],
      extra: [],
    })
  })
})

const repeatingCursorFetch = async () =>
  Response.json({
    success: true,
    result: [{ key: 'product-images/a.webp', size: 1 }],
    result_info: { cursor: 'same', is_truncated: true },
  })

describe('R2 listing pagination (#102 live fix)', () => {
  it('requests 1000 per page and follows cursors instead of truncating at 20', async () => {
    const { listR2Objects } = await import('./media-to-r2.mjs')
    const calls = []
    const fetchImpl = async (url) => {
      calls.push(String(url))
      const parsed = new URL(String(url))
      const prefix = parsed.searchParams.get('prefix')
      if (prefix === 'product-images/' && !parsed.searchParams.has('cursor')) {
        return Response.json({
          success: true,
          result: [
            { key: 'product-images/a.webp', size: 1 },
            { key: 'product-images/b.webp', size: 2 },
          ],
          result_info: { cursor: 'next-page', is_truncated: true, per_page: 1000 },
        })
      }
      if (prefix === 'product-images/' && parsed.searchParams.get('cursor') === 'next-page') {
        return Response.json({
          success: true,
          result: [{ key: 'product-images/c.webp', size: 3 }],
          result_info: { is_truncated: false, per_page: 1000 },
        })
      }
      return Response.json({ success: true, result: [], result_info: { per_page: 1000 } })
    }
    const objects = await listR2Objects(fetchImpl, 'token', 'account', 'bucket')
    expect(objects).toEqual([
      { key: 'product-images/a.webp', size: 1 },
      { key: 'product-images/b.webp', size: 2 },
      { key: 'product-images/c.webp', size: 3 },
    ])
    expect(calls[0]).toContain('per_page=1000')
    expect(calls.some((url) => url.includes('cursor=next-page'))).toBe(true)
  })

  it('fails instead of looping when a cursor repeats', async () => {
    const { listR2Objects } = await import('./media-to-r2.mjs')
    await expect(listR2Objects(repeatingCursorFetch, 'token', 'account', 'bucket')).rejects.toThrow(
      /repeated cursor/,
    )
  })
})
