import { describe, expect, it } from 'bun:test'
import {
  contentTypeFor,
  mediaDestination,
  mediaObjectPaths,
  sanitizePathSegment,
  validateMedia,
} from './media'

const fakeFile = (name: string, type: string, size: number): File => {
  const file = new File([], name, { type })
  Object.defineProperty(file, 'size', { value: size })
  return file
}
const publicUrl = (bucket: string, path: string) =>
  `https://project.supabase.co/storage/v1/object/public/${bucket}/${path}`

const image = fakeFile('Studio Shot.PNG', 'image/png', 1200)
const pdf = fakeFile('manual técnico.pdf', 'application/pdf', 1200)
const video = fakeFile('demo.webm', 'video/webm', 1200)

describe('Organizing uploaded media paths', () => {
  it('sanitizes unsafe characters in uploaded filenames and path segments', () => {
    expect(sanitizePathSegment('SPL LED/800')).toBe('SPL_LED_800')
    expect(sanitizePathSegment('   ')).toBe('archivo')
  })

  it('stores Product images, documents, and videos under the Product media folder', () => {
    expect(mediaDestination({ kind: 'product-image', model: 'SPL LED/800' }, image, 'id1')).toEqual(
      {
        bucket: 'product-images',
        path: 'products/SPL_LED_800/id1_Studio_Shot.PNG',
        cacheControl: '31536000',
      },
    )
    expect(mediaDestination({ kind: 'product-content', model: 'A' }, image, 'id2').path).toBe(
      'products/A/content/images/id2_Studio_Shot.PNG',
    )
    expect(mediaDestination({ kind: 'product-content', model: 'A' }, pdf, 'id3').path).toBe(
      'products/A/content/documents/id3_manual_te_cnico.pdf',
    )
    expect(mediaDestination({ kind: 'product-video', model: 'A' }, video, 'id4').path).toBe(
      'products/A/videos/id4.webm',
    )
  })

  it('stores Site section videos, client logos, and Price list photos outside the Product folder', () => {
    expect(mediaDestination({ kind: 'site-video', section: 'hero' }, video, 'id5').path).toBe(
      'site/hero/id5.webm',
    )
    expect(mediaDestination({ kind: 'client-logo', clientId: 'client 1' }, image, 'id6').path).toBe(
      'clients/client_1/id6.png',
    )
    expect(mediaDestination({ kind: 'price-list-image' }, image, 'id7')).toEqual({
      bucket: 'product-images',
      path: 'price-list/id7.webp',
      cacheControl: '31536000',
    })
  })

  it('detects MP4 video content type from uppercase filenames when the browser omits it', () => {
    expect(contentTypeFor(fakeFile('clip.MP4', '', 100))).toBe('video/mp4')
  })
})

describe('Validating uploaded media files', () => {
  it('enforces the 10 MB size limit on hero videos without restricting other Site section videos', () => {
    const hero = { kind: 'site-video', section: 'hero' } as const
    expect(validateMedia(hero, fakeFile('hero.mp4', 'video/mp4', 10_000_000))).toBeNull()
    const oversized = fakeFile('hero.mp4', 'video/mp4', 10_000_001)
    expect(validateMedia(hero, oversized)).toMatch(/10 MB/)
    expect(validateMedia({ kind: 'site-video', section: 'videos' }, oversized)).toBeNull()
  })

  it('accepts supported client logo formats and rejects GIFs or oversized images', () => {
    expect(validateMedia({ kind: 'client-logo', clientId: '1' }, image)).toBeNull()
    expect(
      validateMedia({ kind: 'client-logo', clientId: '1' }, fakeFile('x.gif', 'image/gif', 1200)),
    ).toMatch(/PNG/)
    expect(
      validateMedia(
        { kind: 'client-logo', clientId: '1' },
        fakeFile('x.png', 'image/png', 10 * 1024 * 1024 + 1),
      ),
    ).toMatch(/10 MB/)
  })

  it('rejects animated GIFs, non-video files, and empty files', () => {
    expect(
      validateMedia({ kind: 'product-image', model: 'A' }, fakeFile('x.gif', 'image/gif', 1200)),
    ).toMatch(/estática/)
    expect(
      validateMedia({ kind: 'product-video', model: 'A' }, fakeFile('x.txt', 'text/plain', 10)),
    ).toMatch(/video/)
    expect(
      validateMedia(
        { kind: 'product-content', model: 'A' },
        fakeFile('x.pdf', 'application/pdf', 0),
      ),
    ).toMatch(/vacío/)
    expect(validateMedia({ kind: 'site-video', section: 'videos' }, video)).toBeNull()
  })
})

describe('Resolving files to delete during cleanup', () => {
  it('includes the original Product image and all optimized size variants for cleanup', () => {
    const original = publicUrl('product-images', 'products/A/id_shot.png')
    const detail = publicUrl('product-images', 'products/A/id_shot.png/optimized-v1/detail.webp')
    const expected = [
      { bucket: 'product-images', path: 'products/A/id_shot.png' },
      { bucket: 'product-images', path: 'products/A/id_shot.png/optimized-v1/thumb.webp' },
      { bucket: 'product-images', path: 'products/A/id_shot.png/optimized-v1/card.webp' },
      { bucket: 'product-images', path: 'products/A/id_shot.png/optimized-v1/detail.webp' },
    ]
    expect(mediaObjectPaths(original)).toEqual(expected)
    expect(mediaObjectPaths(detail)).toEqual(expected)
  })

  it('leaves non-image files and external URLs untouched during variant cleanup', () => {
    expect(mediaObjectPaths(publicUrl('product-images', 'clients/1/logo.png'))).toEqual([
      { bucket: 'product-images', path: 'clients/1/logo.png' },
    ])
    expect(mediaObjectPaths(publicUrl('product-videos', 'products/A/videos/id.mp4'))).toEqual([
      { bucket: 'product-videos', path: 'products/A/videos/id.mp4' },
    ])
    expect(mediaObjectPaths('https://example.com/photo.png')).toEqual([])
    expect(mediaObjectPaths('not a url')).toEqual([])
  })
})

describe('Restricting cleanup to site-managed uploads', () => {
  it('only deletes files in folders managed by the admin uploader', async () => {
    const { isManagedMediaObject } = await import('./media')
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
