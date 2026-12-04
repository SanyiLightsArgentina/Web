import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'bun:test'
import { AdminWriteProvider } from '@/hooks/use-admin-write'
import type { PriceListDraft } from '@/lib/price-list'
import { backendWrapper } from '@/test/backend'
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

describe('usePriceListAdmin', () => {
  it('publishes the new list inside the media session and retires dropped photos', async () => {
    const oldImage = 'https://cdn.test/price-list/old.webp'
    const newImage = 'https://cdn.test/price-list/new.webp'
    const replaceAll = vi.fn(async () => 4)
    const publish = vi.fn(
      async (previousUrls: ReadonlyArray<string>, write: () => Promise<ReadonlyArray<string>>) => {
        expect(replaceAll).not.toHaveBeenCalled()
        const after = await write()
        expect(previousUrls).toEqual([oldImage])
        expect(after).toEqual([newImage])
      },
    )
    const discard = vi.fn(async () => {})
    const start = vi.fn(() => ({ upload: vi.fn(), publish, discard }))
    const { result } = renderHook(() => usePriceListAdmin(), {
      wrapper: wrapperWith({
        media: { start, remove: vi.fn(async () => {}) },
        priceList: { loadItemImages: vi.fn(async () => [oldImage]), replaceAll },
      }),
    })

    const next = draft({ image: newImage })
    let outcome: unknown
    await act(async () => {
      outcome = await result.current.replaceAll([next])
    })

    expect(outcome).toEqual({ ok: true, value: 4 })
    expect(publish).toHaveBeenCalledOnce()
    expect(discard).toHaveBeenCalledOnce()
    expect(replaceAll).toHaveBeenCalledWith([next], expect.any(String), ['Iluminación'])
  })

  it('retires an item photo only after the delete runs', async () => {
    const image = 'https://cdn.test/price-list/item.webp'
    const deleteItem = vi.fn(async () => {})
    const remove = vi.fn(async (urls: ReadonlyArray<string>, write: () => Promise<void>) => {
      expect(deleteItem).not.toHaveBeenCalled()
      await write()
      expect(urls).toEqual([image])
    })
    const { result } = renderHook(() => usePriceListAdmin(), {
      wrapper: wrapperWith({
        media: { start: vi.fn(), remove },
        priceList: { deleteItem },
      }),
    })

    let outcome: unknown
    await act(async () => {
      outcome = await result.current.deleteItem({ id: 1, image })
    })

    expect(outcome).toEqual({ ok: true, value: undefined })
    expect(deleteItem).toHaveBeenCalledWith(1)
  })

  it('edits an item without opening a media session of its own', async () => {
    const saveItem = vi.fn(async () => {})
    const start = vi.fn()
    const { result } = renderHook(() => usePriceListAdmin(), {
      wrapper: wrapperWith({
        media: { start, remove: vi.fn(async () => {}) },
        priceList: { saveItem },
      }),
    })

    const next = { ...draft(), id: 7 }
    await act(async () => {
      await result.current.saveItem(next)
    })

    expect(saveItem).toHaveBeenCalledWith(next)
    expect(start).not.toHaveBeenCalled()
  })
})
