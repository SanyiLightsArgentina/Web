import { describe, expect, it, vi } from 'bun:test'
import { createMediaPublication } from './media-publication'
import type { MediaStore } from './media'

const ORIGIN = 'https://project.supabase.co'

function memoryMediaStore() {
  const uploaded: Array<string> = []
  const removed: Array<string> = []
  const store: MediaStore = {
    async upload(bucket, path) {
      uploaded.push(`${bucket}/${path}`)
      return `${ORIGIN}/storage/v1/object/public/${bucket}/${path}`
    },
    async remove(bucket, path) {
      removed.push(`${bucket}/${path}`)
    },
  }
  return { store, uploaded, removed }
}

const jpeg = () => new File([new Uint8Array([1, 2, 3])], 'beam.jpg', { type: 'image/jpeg' })
const fakeResize = vi.fn(async () => new Blob(['webp'], { type: 'image/webp' }))

describe('Publishing and cleaning up Price list photos', () => {
  it('uploads an optimized WebP photo and deletes it if the edit is cancelled', async () => {
    const { store, uploaded, removed } = memoryMediaStore()
    const pub = createMediaPublication(store, ORIGIN, async () => [], fakeResize)
    const session = pub.start()

    const url = await session.upload(jpeg(), { kind: 'price-list-image' })
    expect(url).toMatch(
      /^https:\/\/project\.supabase\.co\/storage\/v1\/object\/public\/product-images\/price-list\/.+\.webp$/,
    )
    expect(fakeResize).toHaveBeenCalledWith(expect.any(File), 'card')
    expect(uploaded).toHaveLength(1)

    await session.discard()
    expect(removed).toEqual(uploaded)
  })

  it('removes replaced Price list photos once no item references them', async () => {
    const { store, removed } = memoryMediaStore()
    const oldUrl = `${ORIGIN}/storage/v1/object/public/product-images/price-list/old.webp`
    const pub = createMediaPublication(store, ORIGIN, async () => [], fakeResize)
    const session = pub.start()

    const nextUrl = await session.upload(jpeg(), { kind: 'price-list-image' })
    await session.publish([oldUrl], async () => [nextUrl])

    expect(removed).toEqual(['product-images/price-list/old.webp'])
  })

  it('retires Cloudflare media URLs dropped by a publish (#102)', async () => {
    const MEDIA = 'https://sanyi-api.workers.dev'
    const removed: Array<string> = []
    const store: MediaStore = {
      async upload(bucket, path) {
        return `${MEDIA}/media/${bucket}/${path}`
      },
      async remove(bucket, path) {
        removed.push(`${bucket}/${path}`)
      },
    }
    const pub = createMediaPublication(store, MEDIA, async () => [], fakeResize)
    const oldUrl = `${MEDIA}/media/product-images/products/A/id_shot.png/optimized-v1/detail.webp`
    await pub.remove([oldUrl], async () => {})
    expect([...removed].sort()).toEqual([
      'product-images/products/A/id_shot.png',
      'product-images/products/A/id_shot.png/optimized-v1/card.webp',
      'product-images/products/A/id_shot.png/optimized-v1/detail.webp',
      'product-images/products/A/id_shot.png/optimized-v1/thumb.webp',
    ])
  })

  it('keeps a replaced Price list photo while another item still uses it', async () => {
    const { store, removed } = memoryMediaStore()
    const sharedUrl = `${ORIGIN}/storage/v1/object/public/product-images/price-list/shared.webp`
    const pub = createMediaPublication(store, ORIGIN, async () => [sharedUrl], fakeResize)
    const session = pub.start()

    const nextUrl = await session.upload(jpeg(), { kind: 'price-list-image' })
    await session.publish([sharedUrl], async () => [nextUrl])

    expect(removed).toEqual([])
  })

  it('waits for an in-flight publish to finish before discarding so saved photos are never deleted', async () => {
    const { store, removed } = memoryMediaStore()
    const pub = createMediaPublication(store, ORIGIN, async () => [], fakeResize)
    const session = pub.start()
    const url = await session.upload(jpeg(), { kind: 'price-list-image' })

    let finishWrite!: () => void
    const write = new Promise<Array<string>>((resolve) => {
      finishWrite = () => resolve([url])
    })
    const publishing = session.publish([], () => write)
    const discarding = session.discard()

    finishWrite()
    await Promise.all([publishing, discarding])

    expect(removed).toEqual([])
  })

  it('waits for an in-flight upload to finish on cancel before removing the orphaned file', async () => {
    const { store, uploaded, removed } = memoryMediaStore()
    let finishResize!: (blob: Blob) => void
    const slowResize = vi.fn(
      () =>
        new Promise<Blob>((resolve) => {
          finishResize = resolve
        }),
    )
    const pub = createMediaPublication(store, ORIGIN, async () => [], slowResize)
    const session = pub.start()

    const uploading = session.upload(jpeg(), { kind: 'price-list-image' })
    const discarding = session.discard()

    finishResize(new Blob(['webp'], { type: 'image/webp' }))
    await Promise.all([uploading, discarding])

    expect(uploaded).toHaveLength(1)
    expect(removed).toEqual(uploaded)
  })
})

describe('Protecting managed storage files during cleanup', () => {
  const publicObjects = `${ORIGIN}/storage/v1/object/public`
  const priceImages = `${publicObjects}/product-images/price-list`

  it('identifies managed files regardless of URL encoding, query strings, or fragments', async () => {
    const { store, removed } = memoryMediaStore()
    const pub = createMediaPublication(store, ORIGIN, async () => [])
    await pub.remove(
      [
        `${priceImages}/with%20space%2Fphoto%23one.webp?download=1#preview`,
        `${priceImages}/broken%FF.webp`,
        `${priceImages}/broken%2.webp`,
        `${priceImages}/fragment.webp#preview?download=1`,
      ],
      async () => {},
    )
    expect(removed).toEqual([
      'product-images/price-list/with space/photo#one.webp',
      'product-images/price-list/fragment.webp',
    ])
  })

  it('rejects path-traversal and spoofed-origin URLs during media cleanup', async () => {
    const { store, removed } = memoryMediaStore()
    const pub = createMediaPublication(store, ORIGIN, async () => [])
    await pub.remove(
      [
        `${priceImages}/draft/%2e%2E/normalized.webp`,
        `${priceImages}/../manual.webp`,
        `${publicObjects}/../public/product-images/price-list/dot.webp`,
        `${priceImages}/draft\\..\\backslash.webp`,
        `${priceImages}/trailing-space.webp `,
        `${priceImages.replace(ORIGIN, 'HTTPS://PROJECT.SUPABASE.CO:443')}/uppercase.webp`,
        `${priceImages.replace(ORIGIN, `${ORIGIN}.example.org`)}/external.webp`,
        `${priceImages.replace(ORIGIN, 'http://project.supabase.co')}/http.webp`,
      ],
      async () => {},
    )
    expect(removed).toEqual([
      'product-images/price-list/normalized.webp',
      'product-images/price-list/dot.webp',
      'product-images/price-list/backslash.webp',
      'product-images/price-list/trailing-space.webp',
      'product-images/price-list/uppercase.webp',
    ])
  })

  it('keeps all size variants of a referenced image and deletes every variant of an unused image', async () => {
    const { store, removed } = memoryMediaStore()
    const shared = 'product-images/products/model/shared.jpg'
    const retired = 'product-images/products/model/retired.jpg'
    const pub = createMediaPublication(store, ORIGIN, async () => [
      `${publicObjects}/${shared}/optimized-v1/card.webp?download=1`,
      `${publicObjects.replace(ORIGIN, 'https://other.example')}/${retired}`,
    ])
    await pub.remove(
      [
        `${publicObjects}/${shared}`,
        `${publicObjects}/${retired}/optimized-v1/detail.webp`,
        `${publicObjects}/${retired}`,
      ],
      async () => {},
    )
    expect(removed).toEqual([
      retired,
      `${retired}/optimized-v1/thumb.webp`,
      `${retired}/optimized-v1/card.webp`,
      `${retired}/optimized-v1/detail.webp`,
    ])
  })

  it('protects a newly uploaded file if it is staged while cleanup is scanning references', async () => {
    const { store, removed } = memoryMediaStore()
    const scanning = Promise.withResolvers<void>()
    const references = Promise.withResolvers<ReadonlyArray<string>>()
    const pub = createMediaPublication(
      store,
      ORIGIN,
      () => {
        scanning.resolve()
        return references.promise
      },
      fakeResize,
    )
    const session = pub.start()
    const publishing = session.publish([`${priceImages}/old.webp`], async () => [])
    await scanning.promise
    const uploaded = await session.upload(jpeg(), { kind: 'price-list-image' })
    references.resolve([uploaded])
    await publishing

    expect(removed).toEqual(['product-images/price-list/old.webp'])
  })
})
