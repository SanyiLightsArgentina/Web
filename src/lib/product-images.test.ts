import { describe, expect, it, vi } from 'bun:test'
import { createMediaUploadSession, mediaObjectPaths } from './media'
import paths from './optimized-image-paths.json'
import {
  IMAGE_SIZES,
  encodeWebp,
  originalOfVariant,
  productImageUrl,
  resizeProductImage,
  variantPath,
} from './product-images'

const origin = import.meta.env.VITE_PUBLIC_SUPABASE_URL
const root = `${origin}/storage/v1/object/public/product-images/`

describe('Serving optimized Product image URLs', () => {
  it('serves distinct optimized URLs per size while preserving encoding, query strings, and hashes', () => {
    const encoded = paths[0].split('/').map(encodeURIComponent).join('/')
    const source = `${root}${encoded}?download=1#image`
    for (let repeat = 0; repeat < 2; repeat++) {
      for (const size of ['card', 'thumb', 'detail'] as const) {
        const expected = new URL(source)
        expected.pathname += `/optimized-v1/${size}.webp`
        expect(productImageUrl(source, size)).toBe(expected.href)
      }
    }
  })

  it('switches uploaded Product images between sizes and leaves external or invalid URLs unchanged', () => {
    const detail = `${root}products/new/optimized-v1/detail.webp?token=x#photo`
    expect(productImageUrl(detail, 'thumb')).toBe(detail.replace('detail.webp', 'thumb.webp'))
    for (const source of [
      undefined,
      '',
      '/local.png',
      'not a URL',
      `${root}unknown.png`,
      `${root}%ZZ`,
      `https://other.example.com/storage/v1/object/public/product-images/${paths[0]}`,
      `${origin}/other/${paths[0]}`,
    ]) {
      expect(productImageUrl(source, 'card')).toBe(source || '')
      expect(productImageUrl(source, 'card')).toBe(source || '')
    }
  })

  it.each([
    [
      'products/Foto%20%C3%91/optimized-v1/detail.webp#photo?download=1',
      'products/Foto%20%C3%91/optimized-v1/card.webp#photo?download=1',
    ],
    ['products/a/../b/optimized-v1/detail.webp?', 'products/b/optimized-v1/card.webp?'],
    ['products/a/%2E%2e/b/optimized-v1/detail.webp#', 'products/b/optimized-v1/card.webp#'],
    ['products/./b/optimized-v1/detail.webp', 'products/b/optimized-v1/card.webp'],
    [String.raw`products\b/optimized-v1/detail.webp`, 'products/b/optimized-v1/card.webp'],
    [
      "products/b/optimized-v1/thumb.webp?q=it's a photo#Foto Ñ",
      'products/b/optimized-v1/card.webp?q=it%27s%20a%20photo#Foto%20%C3%91',
    ],
    ['products/b/optimized-v1/%64etail.webp', 'products/b/optimized-v1/%64etail.webp'],
  ])('normalizes and escapes Product image URL %s safely', (source, expected) => {
    expect(productImageUrl(root + source, 'card')).toBe(root + expected)
  })

  it('refreshes cached Product image URLs when the storage origin configuration changes', () => {
    const key = 'VITE_PUBLIC_SUPABASE_URL'
    const previous = process.env[key]
    const first = `${root}products/env-override/optimized-v1/detail.webp`
    const nextOrigin = 'https://other-supabase.example'
    const next = first.replace(origin, nextOrigin)
    try {
      expect(productImageUrl(first, 'card')).toBe(first.replace('detail.webp', 'card.webp'))
      expect(productImageUrl(next, 'card')).toBe(next)
      process.env[key] = nextOrigin + '/ignored-path'
      expect(productImageUrl(first, 'card')).toBe(first)
      expect(productImageUrl(next, 'card')).toBe(next.replace('detail.webp', 'card.webp'))
      process.env[key] = 'invalid'
      expect(productImageUrl(next, 'card')).toBe(next)
    } finally {
      if (previous === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = previous
      }
    }
    expect(productImageUrl(first, 'card')).toBe(first.replace('detail.webp', 'card.webp'))
  })

  it('caches resolved Product image URLs and evicts the oldest entries at capacity', () => {
    const NativeURL = globalThis.URL
    const parse = vi.fn((source: string, base?: string | URL) => new NativeURL(source, base))
    Reflect.set(globalThis, 'URL', parse)
    try {
      const first = `${root}./${paths[1]}?cache-test=1`
      const expected = productImageUrl(first, 'card')
      expect(parse).toHaveBeenCalled()
      parse.mockClear()
      expect(productImageUrl(first, 'card')).toBe(expected)
      expect(parse).not.toHaveBeenCalled()
      for (let index = 0; index < 1024; index++) {
        productImageUrl(`${root}unknown-${index}.png`, 'card')
      }
      parse.mockClear()
      expect(productImageUrl(first, 'card')).toBe(expected)
      expect(parse).toHaveBeenCalled()
    } finally {
      globalThis.URL = NativeURL
    }
  })
})

describe('Product image size variants', () => {
  it('maps between original Product image paths and their optimized size variants', () => {
    for (const size of IMAGE_SIZES) {
      expect(originalOfVariant(variantPath('products/A/id_shot.png', size))).toBe(
        'products/A/id_shot.png',
      )
    }
    expect(originalOfVariant('products/A/id_shot.png')).toBeNull()
    expect(originalOfVariant('products/A/optimized-v1/huge.webp')).toBeNull()
  })

  it('serves and deletes the exact same image variant paths that uploading stores', async () => {
    const stored: Array<string> = []
    const store = {
      remove: vi.fn(),
      upload: vi.fn(async (bucket: string, path: string) => {
        stored.push(path)
        return `${origin}/storage/v1/object/public/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`
      }),
    }
    const upload = createMediaUploadSession(
      store,
      async () => new Blob(['webp'], { type: 'image/webp' }),
    )
    const url = await upload(new File(['x'], 'Foto Ñ.png', { type: 'image/png' }), {
      kind: 'product-image',
      model: 'SPL 1',
    })

    const served = IMAGE_SIZES.map((size) =>
      decodeURIComponent(new URL(productImageUrl(url, size)).pathname.split('/product-images/')[1]),
    )
    expect(served.sort()).toEqual([...stored].sort())

    const retired = mediaObjectPaths(url).map((object) => object.path)
    expect(retired).toEqual(expect.arrayContaining(stored))
  })

  it('resolves variants against the Cloudflare media origin when configured (#102)', () => {
    const key = 'VITE_MEDIA_ORIGIN'
    const previous = process.env[key]
    const media = 'https://sanyi-api.workers.dev'
    const root = `${media}/media/product-images/`
    try {
      process.env[key] = media
      const detail = `${root}products/A/id_shot.png/optimized-v1/detail.webp?token=x#photo`
      expect(productImageUrl(detail, 'thumb')).toBe(detail.replace('detail.webp', 'thumb.webp'))
      expect(productImageUrl(detail, 'card')).toBe(detail.replace('detail.webp', 'card.webp'))
      const encoded = paths[0].split('/').map(encodeURIComponent).join('/')
      const original = `${root}${encoded}`
      expect(productImageUrl(original, 'card')).toBe(`${root}${variantPath(encoded, 'card')}`)
      expect(productImageUrl(`${root}unknown.png`, 'card')).toBe(`${root}unknown.png`)
      expect(productImageUrl('https://other.example.com/media/product-images/x.png', 'card')).toBe(
        'https://other.example.com/media/product-images/x.png',
      )
      // Supabase URLs keep resolving while both origins are configured.
      const supabaseDetail = `${origin}/storage/v1/object/public/product-images/products/A/id_shot.png/optimized-v1/detail.webp`
      expect(productImageUrl(supabaseDetail, 'card')).toBe(
        supabaseDetail.replace('detail.webp', 'card.webp'),
      )
    } finally {
      if (previous === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = previous
      }
    }
  })

  it('rejects animated GIFs and non-image files before attempting to resize them', async () => {
    await expect(
      resizeProductImage(new File(['x'], 'a.gif', { type: 'image/gif' }), 'card'),
    ).rejects.toThrow(/estática/)
    await expect(
      resizeProductImage(new File(['x'], 'a.pdf', { type: 'application/pdf' }), 'card'),
    ).rejects.toThrow(/estática/)
  })
})

describe('Encoding a variant as WebP', () => {
  const png = new Blob(['png'], { type: 'image/png' })
  const webp = new Blob(['native'], { type: 'image/webp' })
  const pixels = { data: new Uint8ClampedArray(4), width: 1, height: 1 }
  const encoder = vi.fn(async () => new TextEncoder().encode('wasm').buffer)
  void vi.mock('@jsquash/webp/encode', () => ({ default: encoder }))

  function fakeCanvas(result: Blob | null) {
    const canvas = document.createElement('canvas')
    canvas.toBlob = (callback) => callback(result)
    const context = Object.assign(Object.create(null), { getImageData: () => pixels })
    return { canvas, context }
  }

  it('keeps the browser encoder when it writes WebP', async () => {
    const { canvas, context } = fakeCanvas(webp)
    expect(await encodeWebp(canvas, context, 0.82)).toBe(webp)
    expect(encoder).not.toHaveBeenCalled()
  })

  it('falls back to WebAssembly when the browser answers with a PNG or nothing, like Safari', async () => {
    for (const result of [png, null]) {
      const { canvas, context } = fakeCanvas(result)
      const blob = await encodeWebp(canvas, context, 0.82)
      expect(blob.type).toBe('image/webp')
      expect(await blob.text()).toBe('wasm')
    }
    expect(encoder).toHaveBeenLastCalledWith(pixels, { quality: 82 })
  })
})
