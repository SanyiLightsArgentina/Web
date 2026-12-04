export const queryKeys = {
  products: ['products'] as const,
  categories: ['categories'] as const,
  siteSettings: ['site-settings'] as const,
  priceList: (token: string) => ['price-list', token] as const,
  priceListItems: ['price-list-items'] as const,
  priceListSettings: ['price-list-settings'] as const,
  priceListLinks: ['price-list-links'] as const,
  siteMetrics: (days: number) => ['site-metrics', days] as const,
}

export const SUPABASE_STALE_TIME_MS = 5 * 60 * 1000
export const SUPABASE_GC_TIME_MS = 30 * 60 * 1000
export const SITE_SETTINGS_STALE_TIME_MS = 60 * 1000
