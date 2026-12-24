import { describe, expect, it } from 'bun:test'
import { isManagedMediaObject } from './media.ts'

describe('Restricting cleanup to site-managed uploads', () => {
  it('only deletes files in folders managed by the admin uploader', () => {
    expect(
      isManagedMediaObject({
        bucket: 'product-content',
        path: 'products/A/content/documents/x.pdf',
      }),
    ).toBe(true)
    expect(isManagedMediaObject({ bucket: 'product-videos', path: 'site/hero/x.mp4' })).toBe(true)
    expect(isManagedMediaObject({ bucket: 'product-images', path: 'clients/1/x.png' })).toBe(true)
    expect(isManagedMediaObject({ bucket: 'product-images', path: 'price-list/abc.webp' })).toBe(
      true,
    )
    expect(isManagedMediaObject({ bucket: 'product-images', path: 'site/hero/x.mp4' })).toBe(false)
    expect(isManagedMediaObject({ bucket: 'product-videos', path: 'manual/intro.mp4' })).toBe(false)
    expect(isManagedMediaObject({ bucket: 'other', path: 'products/A/x.png' })).toBe(false)
  })
})
