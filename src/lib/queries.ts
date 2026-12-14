import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
    },
  },
})

const productDetailKey = ['product-detail'] as const
const siteMetricsKey = ['site-metrics'] as const
const linkMetricsKey = ['link-metrics'] as const
const webVitalsKey = ['web-vitals'] as const

export const queryKeys = {
  products: ['products'] as const,
  productDetail: (model: string) => [...productDetailKey, model] as const,
  categories: ['categories'] as const,
  siteSettings: ['site-settings'] as const,
  priceList: (token: string) => ['price-list', token] as const,
  priceListItems: ['price-list-items'] as const,
  priceListSettings: ['price-list-settings'] as const,
  priceListLinks: ['price-list-links'] as const,
  siteMetrics: (days: number) => [...siteMetricsKey, days] as const,
  linkMetrics: (days: number) => [...linkMetricsKey, days] as const,
  webVitals: (days: number) => [...webVitalsKey, days] as const,
  sellers: ['sellers'] as const,
}

/** Reads that depend on who is signed in: a seller only sees their own links. */
const panelQueryKeys = [
  queryKeys.priceListLinks,
  queryKeys.priceListItems,
  queryKeys.priceListSettings,
  queryKeys.sellers,
  // Prefixes, so every period the metrics board asked for is evicted too.
  linkMetricsKey,
  siteMetricsKey,
  webVitalsKey,
]

/** Drops every panel read, so one account's data cannot show up for the next one. */
export function clearPanelQueries(client: QueryClient): void {
  for (const queryKey of panelQueryKeys) {
    client.removeQueries({ queryKey })
  }
}

export const SUPABASE_STALE_TIME_MS = 5 * 60 * 1000
export const SUPABASE_GC_TIME_MS = 30 * 60 * 1000
export const SITE_SETTINGS_STALE_TIME_MS = 60 * 1000

/** Which reads each admin write makes stale. */
export type WriteKind =
  | 'product'
  | 'category'
  | 'category-order'
  | 'site-section'
  | 'price-list'
  | 'price-link'
  | 'seller'

const dependents: Record<WriteKind, ReadonlyArray<ReadonlyArray<string>>> = {
  product: [queryKeys.products, productDetailKey],
  // Renaming or removing a Category changes the label stored on every Product.
  category: [queryKeys.products, queryKeys.categories],
  // The catalog order is derived from site settings, so products need no refetch.
  'category-order': [queryKeys.siteSettings],
  'site-section': [queryKeys.siteSettings],
  // Publishing a new list also revokes every active link (replace_price_list).
  'price-list': [queryKeys.priceListItems, queryKeys.priceListSettings, queryKeys.priceListLinks],
  'price-link': [queryKeys.priceListLinks],
  seller: [queryKeys.sellers],
}

export async function invalidateAfterWrite(client: QueryClient, kind: WriteKind): Promise<void> {
  await Promise.all(dependents[kind].map((queryKey) => client.invalidateQueries({ queryKey })))
}
