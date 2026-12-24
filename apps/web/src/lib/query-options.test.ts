import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'bun:test'
import type { Product } from '@sanyi/core/catalog'
import { defaultSettings } from '@sanyi/core/site-settings'
import { createCloudflareBackend } from '@/lib/cloudflare-backend'
import { queryKeys } from '@/lib/queries'
import { ensureProduct } from '@/lib/query-options'
import { testBackend } from '@/test/backend'

const product = (model: string): Product => ({
  id: 1,
  model,
  description: '',
  category_id: 1,
  images: [],
  contents: [],
  videos: [],
  new: false,
})

const setup = () => {
  const loadProducts = vi.fn(async ({ fresh }: { fresh?: boolean } = {}) =>
    fresh ? [product('OLD'), product('NEW')] : [product('OLD')],
  )
  const backend = testBackend({
    catalog: {
      loadProducts,
      loadCategories: async () => [],
      loadSiteSettings: async () => defaultSettings,
    },
  })
  return { backend, loadProducts, client: new QueryClient() }
}

describe('ensureProduct', () => {
  it('reads the catalog again when a cached one lacks the Product', async () => {
    const { backend, client } = setup()
    await ensureProduct(client, backend, 'NEW')
    expect(client.getQueryData<Array<Product>>(queryKeys.products)).toHaveLength(2)
  })

  it('reads it once when the Product is there', async () => {
    const { backend, client, loadProducts } = setup()
    await ensureProduct(client, backend, 'OLD')
    expect(loadProducts).toHaveBeenCalledTimes(1)
  })
})

const cacheModes = async (token: string | null, fresh?: boolean) => {
  const modes: Array<RequestCache | undefined> = []
  const { catalog } = createCloudflareBackend('https://api.test', {
    storage: { getItem: () => token, setItem: () => {}, removeItem: () => {} },
    fetchImpl: async (_url, init) => {
      modes.push(init?.cache)
      return Response.json([])
    },
  })
  await catalog.loadProducts({ fresh })
  return modes
}

describe('Catalog reads and the browser cache', () => {
  it('lets visitors reuse it, but not the panel or a fresh read', async () => {
    expect(await cacheModes(null)).toEqual(['default'])
    expect(await cacheModes('panel-token')).toEqual(['reload'])
    expect(await cacheModes(null, true)).toEqual(['reload'])
  })
})
