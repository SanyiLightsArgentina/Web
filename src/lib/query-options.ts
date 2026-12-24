import { queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import type { Backend } from '@/lib/backend'
import { findProductByModel, joinCatalog } from '@/lib/catalog'
import {
  queryKeys,
  SITE_SETTINGS_STALE_TIME_MS,
  SUPABASE_GC_TIME_MS,
  SUPABASE_STALE_TIME_MS,
} from '@/lib/queries'

// One definition per read, so route loaders, hooks and intent preloading share
// the same query key, fetch and cache policy. Queries still run through the
// Backend in scope, which is what tests replace.

export function productsQueryOptions(backend: Backend) {
  return queryOptions({
    queryKey: queryKeys.products,
    queryFn: () => backend.catalog.loadProducts(),
    staleTime: SUPABASE_STALE_TIME_MS,
    gcTime: SUPABASE_GC_TIME_MS,
  })
}

export function productDetailQueryOptions(backend: Backend, model: string) {
  return queryOptions({
    queryKey: queryKeys.productDetail(model),
    queryFn: async () =>
      backend.catalog.loadProductDetail ? backend.catalog.loadProductDetail(model) : null,
    staleTime: SUPABASE_STALE_TIME_MS,
    gcTime: SUPABASE_GC_TIME_MS,
  })
}

export function categoriesQueryOptions(backend: Backend) {
  return queryOptions({
    queryKey: queryKeys.categories,
    queryFn: () => backend.catalog.loadCategories(),
    staleTime: SUPABASE_STALE_TIME_MS,
    gcTime: SUPABASE_GC_TIME_MS,
  })
}

export function siteSettingsQueryOptions(backend: Backend) {
  return queryOptions({
    queryKey: queryKeys.siteSettings,
    queryFn: () => backend.catalog.loadSiteSettings(),
    staleTime: SITE_SETTINGS_STALE_TIME_MS,
  })
}

/** Warms every read a Catalog route renders, so the first view never waits on the cache. */
export function ensureCatalog(queryClient: QueryClient, backend: Backend) {
  return Promise.all([
    queryClient.ensureQueryData(productsQueryOptions(backend)),
    queryClient.ensureQueryData(categoriesQueryOptions(backend)),
    queryClient.ensureQueryData(siteSettingsQueryOptions(backend)),
  ])
}

/**
 * The catalog for one Product page. A returning visitor's browser may hold a
 * catalog older than the link they opened, so a missing model is read again.
 */
export async function ensureProduct(queryClient: QueryClient, backend: Backend, model: string) {
  const [products] = await ensureCatalog(queryClient, backend)
  if (findProductByModel(joinCatalog(products, []), model)) {
    return
  }
  const fresh = await backend.catalog.loadProducts({ fresh: true }).catch(() => null)
  if (fresh) {
    queryClient.setQueryData(queryKeys.products, fresh)
  }
}

/** Drops cached catalog failures so a route error's retry reads again from the Backend. */
export function resetCatalog(queryClient: QueryClient): Promise<void> {
  return Promise.all([
    queryClient.resetQueries({ queryKey: queryKeys.products }),
    queryClient.resetQueries({ queryKey: ['product-detail'] }),
    queryClient.resetQueries({ queryKey: queryKeys.categories }),
    queryClient.resetQueries({ queryKey: queryKeys.siteSettings }),
  ]).then(() => undefined)
}

/** The client-facing read behind a private link; `data` is null for an unknown or revoked link. */
export function priceListByTokenQueryOptions(backend: Backend, token: string) {
  return queryOptions({
    queryKey: queryKeys.priceList(token),
    queryFn: () => backend.priceList.loadByToken(token),
    staleTime: 0,
    // The route loader's fetch is the visit. Keep its result just long enough for
    // the page to mount, and never fetch again there, or one open counts twice.
    gcTime: 60_000,
    refetchOnMount: false,
    retry: 1,
  })
}

export function priceListItemsQueryOptions(backend: Backend) {
  return queryOptions({
    queryKey: queryKeys.priceListItems,
    queryFn: () => backend.priceList.loadItems(),
  })
}

export function priceListSettingsQueryOptions(backend: Backend) {
  return queryOptions({
    queryKey: queryKeys.priceListSettings,
    queryFn: () => backend.priceList.loadSettings(),
  })
}

export function priceListLinksQueryOptions(backend: Backend) {
  return queryOptions({
    queryKey: queryKeys.priceListLinks,
    queryFn: () => backend.priceList.loadLinks(),
  })
}

export function siteMetricsQueryOptions(backend: Backend, days: number) {
  return queryOptions({
    queryKey: queryKeys.siteMetrics(days),
    queryFn: () => backend.metrics.load(days),
    staleTime: 60_000,
  })
}

export function linkMetricsQueryOptions(backend: Backend, days: number) {
  return queryOptions({
    queryKey: queryKeys.linkMetrics(days),
    queryFn: () => backend.metrics.loadLinks(days),
    staleTime: 60_000,
  })
}

export function sellerAccountsQueryOptions(backend: Backend) {
  return queryOptions({
    queryKey: queryKeys.sellers,
    queryFn: () => backend.sellers.list(),
  })
}

export function webVitalsQueryOptions(backend: Backend, days: number) {
  return queryOptions({
    queryKey: queryKeys.webVitals(days),
    queryFn: () => backend.metrics.loadWebVitals(days),
    staleTime: 60_000,
  })
}
