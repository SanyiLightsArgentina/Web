import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'bun:test'
import { AdminWriteProvider } from '@/hooks/use-admin-write'
import type { PriceListDraft } from '@sanyi/core/price-list'
import { backendWrapper, inMemoryMediaPublication } from '@/test/backend'
import type { Backend } from '@/lib/backend'
import { usePriceListAdmin } from './use-price-list'

const draft = (fields: Partial<PriceListDraft> = {}): PriceListDraft => ({
  sector: 'Iluminación',
  family: 'Beam',
  name: 'Equipo',
  model: 'M-1',
  price: 100,
  price_per: '',
  pack_type: '',
  pack_qty: null,
  pack_area: null,
  is_new: false,
  image: '',
  ...fields,
})

function wrapperWith(parts: { media: Backend['media']; priceList: Partial<Backend['priceList']> }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const Inner = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <AdminWriteProvider>{children}</AdminWriteProvider>
    </QueryClientProvider>
  )
  return backendWrapper(
    {
      media: parts.media,
      priceList: {
        loadItems: async () => [],
        loadSettings: async () => ({ updated_on: '2026-12-04', sectors: [] }),
        loadLinks: async () => [],
        ...parts.priceList,
      },
    },
    Inner,
  )
}

describe('Managing Price list media on admin edits', () => {
  it('publishes a replacement Price list and removes photos no longer referenced', async () => {
    const oldImage = 'https://cdn.test/price-list/old.webp'
    const newImage = 'https://cdn.test/price-list/new.webp'
    const replaceAll = vi.fn(async () => 4)
    const media = inMemoryMediaPublication()
    const { result } = renderHook(() => usePriceListAdmin(), {
      wrapper: wrapperWith({
        media,
        priceList: { loadItemImages: async () => [oldImage], replaceAll },
      }),
    })

    const next = draft({ image: newImage })
    let outcome: unknown
    await act(async () => {
      outcome = await result.current.replaceAll([next])
    })

    expect(outcome).toEqual({ ok: true, value: 4 })
    expect(replaceAll).toHaveBeenCalledWith([next], expect.any(String), ['Iluminación'])
    expect(media.removed).toEqual([oldImage])
  })

  it('removes a deleted Price list item photo only after deletion succeeds', async () => {
    const image = 'https://cdn.test/price-list/item.webp'
    const deleteItem = vi.fn(async () => {})
    const media = inMemoryMediaPublication()
    const { result } = renderHook(() => usePriceListAdmin(), {
      wrapper: wrapperWith({
        media,
        priceList: { deleteItem },
      }),
    })

    let outcome: unknown
    await act(async () => {
      outcome = await result.current.deleteItem({ id: 1, image })
    })

    expect(outcome).toEqual({ ok: true, value: undefined })
    expect(deleteItem).toHaveBeenCalledWith(1)
    expect(media.removed).toEqual([image])
  })

  it('keeps the uploaded photo when the new item editor closes', async () => {
    const media = inMemoryMediaPublication()
    const session = media.start()
    const addItem = vi.fn(async () => {})
    const { result } = renderHook(() => usePriceListAdmin(), {
      wrapper: wrapperWith({ media, priceList: { addItem } }),
    })
    const image = await session.upload(new File(['img'], 'photo.png'), { kind: 'price-list-image' })
    const item = { ...draft(), image }
    await act(async () => {
      await result.current.addItem(session, item)
    })
    await session.discard()
    expect(addItem).toHaveBeenCalledWith({ ...item, sort: 1_000_000 })
    expect(media.removed).toEqual([])
  })

  it('removes a replaced Price list item photo while keeping an unchanged photo', async () => {
    const oldImage = 'https://cdn.test/price-list/old.webp'
    const newImage = 'https://cdn.test/price-list/new.webp'
    const saveItem = vi.fn(async () => {})
    const media = inMemoryMediaPublication()
    const { result } = renderHook(() => usePriceListAdmin(), {
      wrapper: wrapperWith({
        media,
        priceList: { saveItem },
      }),
    })

    const next = { ...draft(), id: 7, image: newImage }
    await act(async () => {
      await result.current.saveItem(media.start(), next, oldImage)
    })
    await act(async () => {
      await result.current.saveItem(media.start(), next, newImage)
    })

    expect(saveItem).toHaveBeenCalledTimes(2)
    expect(media.removed).toEqual([oldImage])
  })
})
