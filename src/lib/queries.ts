import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
    },
  },
})

export const queryKeys = {
  products: ['products'] as const,
  categories: ['categories'] as const,
  siteSettings: ['site-settings'] as const,
  priceList: (token: string) => ['price-list', token] as const,
  priceListItems: ['price-list-items'] as const,
  priceListSettings: ['price-list-settings'] as const,
  priceListLinks: ['price-list-links'] as const,
  siteMetrics: (days: number) => ['site-metrics', days] as const,
  linkMetrics: (days: number) => ['link-metrics', days] as const,
  sellers: ['sellers'] as const,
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
  product: [queryKeys.products],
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
