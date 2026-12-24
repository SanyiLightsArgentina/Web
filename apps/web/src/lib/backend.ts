import type { SiteSectionUpdate } from '@sanyi/core/site-settings'
import type { AdminAuthStore } from './auth'
import type { CatalogReadStore } from './catalog-store'
import type { CatalogWriteStore } from './catalog-writes'
import { createCloudflareBackend } from './cloudflare-backend'
import type { MediaPublication } from './media-publication'
import type { PriceListStore } from './price-list'
import type { SellerAccountsStore } from './sellers'
import type { SiteMetricsStore } from './site-metrics'

/**
 * Every adapter the app reads and writes through, chosen once at the
 * composition root (App) and supplied to hooks by BackendProvider. Tests
 * provide in-memory adapters for the parts they exercise.
 */
export interface Backend {
  auth: AdminAuthStore
  catalog: CatalogReadStore
  writes: CatalogWriteStore
  siteSections: { save(update: SiteSectionUpdate): Promise<SiteSectionUpdate> }
  media: MediaPublication
  priceList: PriceListStore
  metrics: SiteMetricsStore
  sellers: SellerAccountsStore
}

let productionBackend: Backend | undefined

/** The Cloudflare Worker this build points at, created on first use. */
export function getProductionBackend(): Backend {
  if (!productionBackend) {
    const origin = import.meta.env.VITE_MEDIA_ORIGIN
    if (!origin) {
      throw new Error('Falta VITE_MEDIA_ORIGIN, el origen del Worker (apps/api).')
    }
    productionBackend = createCloudflareBackend(origin)
  }
  return productionBackend
}
