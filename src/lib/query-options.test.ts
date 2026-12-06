import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'bun:test'
import type { Backend } from '@/lib/backend'
import {
  queryKeys,
  SITE_SETTINGS_STALE_TIME_MS,
  SUPABASE_GC_TIME_MS,
  SUPABASE_STALE_TIME_MS,
} from '@/lib/queries'
import { testBackend } from '@/test/backend'
import { defaultSettings } from '@/lib/site-settings'
import {
  categoriesQueryOptions,
  ensureCatalog,
  linkMetricsQueryOptions,
  priceListByTokenQueryOptions,
  priceListItemsQueryOptions,
  priceListLinksQueryOptions,
  priceListSettingsQueryOptions,
  productsQueryOptions,
  resetCatalog,
  sellerAccountsQueryOptions,
  siteMetricsQueryOptions,
  siteSettingsQueryOptions,
  webVitalsQueryOptions,
} from './query-options'

function readBackend(overrides: Parameters<typeof testBackend>[0] = {}): Backend {
  return testBackend(overrides)
}

describe('shared query options', () => {
  it('uses the existing keys, stale times and gc times', () => {
    const backend = readBackend()
    const products = productsQueryOptions(backend)
    expect([...products.queryKey]).toEqual([...queryKeys.products])
    expect(products.staleTime).toBe(SUPABASE_STALE_TIME_MS)
    expect(products.gcTime).toBe(SUPABASE_GC_TIME_MS)

    const categories = categoriesQueryOptions(backend)
    expect([...categories.queryKey]).toEqual([...queryKeys.categories])
    expect(categories.staleTime).toBe(SUPABASE_STALE_TIME_MS)

    const settings = siteSettingsQueryOptions(backend)
    expect([...settings.queryKey]).toEqual([...queryKeys.siteSettings])
    expect(settings.staleTime).toBe(SITE_SETTINGS_STALE_TIME_MS)
  })

  it('keeps the private-link policy and the panel keys', () => {
    const backend = readBackend()
    const priceList = priceListByTokenQueryOptions(backend, 'token-1')
    expect([...priceList.queryKey]).toEqual([...queryKeys.priceList('token-1')])
    expect(priceList.staleTime).toBe(0)
    // The loader's fetch is the visit: kept until mount, never fetched again there.
    expect(priceList.gcTime).toBe(60_000)
    expect(priceList.refetchOnMount).toBe(false)
    expect(priceList.retry).toBe(1)

    expect([...priceListItemsQueryOptions(backend).queryKey]).toEqual([...queryKeys.priceListItems])
    expect([...priceListSettingsQueryOptions(backend).queryKey]).toEqual([
      ...queryKeys.priceListSettings,
    ])
    expect([...priceListLinksQueryOptions(backend).queryKey]).toEqual([...queryKeys.priceListLinks])
    expect([...siteMetricsQueryOptions(backend, 7).queryKey]).toEqual([...queryKeys.siteMetrics(7)])
    expect([...linkMetricsQueryOptions(backend, 30).queryKey]).toEqual([
      ...queryKeys.linkMetrics(30),
    ])
    expect([...webVitalsQueryOptions(backend, 7).queryKey]).toEqual([...queryKeys.webVitals(7)])
    expect([...sellerAccountsQueryOptions(backend).queryKey]).toEqual([...queryKeys.sellers])
  })

  it('reads through the injected Backend and reuses fresh data instead of fetching again', async () => {
    const loadProducts = vi.fn(async () => [])
    const backend = readBackend({ catalog: { loadProducts } })
    const client = new QueryClient()

    await client.ensureQueryData(productsQueryOptions(backend))
    await client.ensureQueryData(productsQueryOptions(backend))

    expect(loadProducts).toHaveBeenCalledOnce()
  })

  it('warms every catalog read once and resets them together', async () => {
    const loadProducts = vi.fn(async () => [])
    const loadCategories = vi.fn(async () => [])
    const loadSiteSettings = vi.fn(async () => defaultSettings)
    const backend = readBackend({
      catalog: { loadProducts, loadCategories, loadSiteSettings },
    })
    const client = new QueryClient()

    await ensureCatalog(client, backend)
    await ensureCatalog(client, backend)

    expect(loadProducts).toHaveBeenCalledOnce()
    expect(loadCategories).toHaveBeenCalledOnce()
    expect(loadSiteSettings).toHaveBeenCalledOnce()

    await resetCatalog(client)

    expect(client.getQueryData(queryKeys.products)).toBeUndefined()
    expect(client.getQueryData(queryKeys.categories)).toBeUndefined()
    expect(client.getQueryData(queryKeys.siteSettings)).toBeUndefined()
  })
})
