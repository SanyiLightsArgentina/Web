import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'bun:test'
import { AdminWriteProvider } from '@/hooks/use-admin-write'
import { createMediaPublication } from '@/lib/media-publication'
import { productMedia } from '@/lib/product-media'
import { defaultSettings } from '@/lib/site-settings'
import { backendWrapper } from '@/test/backend'
import { ProductAdminProvider, useProductAdmin } from './use-product-admin'

const product = {
  id: 7,
  model: 'Lamp',
  category_id: 1,
  description: 'Light',
  new: false,
  images: [],
  contents: [],
  videos: [],
}

function harness(media: ReturnType<typeof createMediaPublication>) {
  const writes = {
    insertProduct: vi.fn(async () => product),
    updateProduct: vi.fn(async () => product),
    deleteProduct: vi.fn(async () => {}),
  }
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const Inner = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <AdminWriteProvider>
        <ProductAdminProvider>{children}</ProductAdminProvider>
      </AdminWriteProvider>
    </QueryClientProvider>
  )
  const wrapper = backendWrapper(
    {
      catalog: {
        loadProducts: async () => [],
        loadCategories: async () => [],
        loadSiteSettings: async () => defaultSettings,
      },
      writes,
      media,
    },
    Inner,
  )
  return { writes, wrapper }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('product admin', () => {
  it('switches between create and edit and closes only after a successful save', async () => {
    const store = { upload: vi.fn(), remove: vi.fn(async () => {}) }
    const { writes, wrapper } = harness(
      createMediaPublication(store, 'https://project.supabase.co', async () => []),
    )
    const { result } = renderHook(useProductAdmin, { wrapper })
    act(() => result.current.onEditProduct(product))
    expect(result.current.editingProduct).toEqual(product)
    writes.updateProduct.mockRejectedValueOnce(new Error('offline'))
    await act(async () => {
      await expect(result.current.onSaveProduct(product, productMedia())).rejects.toThrow('offline')
    })
    expect(result.current.editingProduct).toEqual(product)
    await act(async () => {
      await result.current.onSaveProduct(product, productMedia())
    })
    expect(writes.updateProduct).toHaveBeenCalledWith(7, product)
    expect(result.current.editingProduct).toBeNull()
    act(() => result.current.onAddProduct())
    expect(result.current.isAddingProduct).toBe(true)
    await act(async () => {
      await result.current.onSaveProduct(product, productMedia())
    })
    expect(writes.insertProduct).toHaveBeenCalledWith(product)
    expect(result.current.isAddingProduct).toBe(false)
  })
  it('keeps failed deletion available for retry and cancels without writing', async () => {
    const store = { upload: vi.fn(), remove: vi.fn(async () => {}) }
    const { writes, wrapper } = harness(
      createMediaPublication(store, 'https://project.supabase.co', async () => []),
    )
    const { result } = renderHook(useProductAdmin, { wrapper })
    act(() => result.current.onDeleteProduct(product))
    writes.deleteProduct.mockRejectedValueOnce(new Error('offline'))
    await act(async () => {
      await result.current.confirmDeleteProduct()
    })
    expect(result.current.deleteProductConfirmation).toEqual(product)
    await act(async () => {
      await result.current.confirmDeleteProduct()
    })
    expect(result.current.deleteProductConfirmation).toBeNull()
    act(() => {
      result.current.onDeleteProduct(product)
      result.current.cancelDeleteProduct()
    })
    expect(writes.deleteProduct).toHaveBeenCalledTimes(2)
  })
})

describe('product admin media, through the Backend seam', () => {
  it('retires a replaced Product image only after the edit is saved', async () => {
    const origin = 'https://project.supabase.co'
    const old = `${origin}/storage/v1/object/public/product-content/products/Lamp/manual.pdf`
    const store = { upload: vi.fn(), remove: vi.fn(async () => {}) }
    const { writes, wrapper } = harness(createMediaPublication(store, origin, async () => []))
    const { result } = renderHook(useProductAdmin, { wrapper })
    const edited = { ...product, contents: [old] }

    act(() => result.current.onEditProduct(edited))
    writes.updateProduct.mockRejectedValueOnce(new Error('offline'))
    await act(async () => {
      await expect(result.current.onSaveProduct(product, productMedia())).rejects.toThrow('offline')
    })
    expect(store.remove).not.toHaveBeenCalled()

    await act(async () => {
      await result.current.onSaveProduct(product, productMedia())
    })
    expect(store.remove).toHaveBeenCalledTimes(1)
    expect(store.remove).toHaveBeenCalledWith('product-content', 'products/Lamp/manual.pdf')
  })
})
