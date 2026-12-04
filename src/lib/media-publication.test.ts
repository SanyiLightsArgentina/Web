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

describe('MediaPublication for price-list images', () => {
  it('uploads a resized WebP and discards it when the editor is cancelled', async () => {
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

  it('retires replaced price-list photos once nothing else references them', async () => {
    const { store, removed } = memoryMediaStore()
    const oldUrl = `${ORIGIN}/storage/v1/object/public/product-images/price-list/old.webp`
    const pub = createMediaPublication(store, ORIGIN, async () => [], fakeResize)
    const session = pub.start()

    const nextUrl = await session.upload(jpeg(), { kind: 'price-list-image' })
    await session.publish([oldUrl], async () => [nextUrl])

    expect(removed).toEqual(['product-images/price-list/old.webp'])
  })

  it('keeps a replaced price-list photo when another item still references it', async () => {
    const { store, removed } = memoryMediaStore()
    const sharedUrl = `${ORIGIN}/storage/v1/object/public/product-images/price-list/shared.webp`
    const pub = createMediaPublication(store, ORIGIN, async () => [sharedUrl], fakeResize)
    const session = pub.start()

    const nextUrl = await session.upload(jpeg(), { kind: 'price-list-image' })
    await session.publish([sharedUrl], async () => [nextUrl])

    expect(removed).toEqual([])
  })

  it('defers discard until an in-flight publish finishes so committed photos are never deleted', async () => {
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

  it('defers discard until an in-flight resize/upload finishes and then removes the orphan', async () => {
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
