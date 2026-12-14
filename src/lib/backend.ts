import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseAdminAuth } from './auth'
import type { AdminAuthStore } from './auth'
import { createSupabaseCatalogStore } from './catalog-store'
import type { CatalogReadStore } from './catalog-store'
import { createSupabaseCatalogWrites } from './catalog-writes'
import type { CatalogWriteStore } from './catalog-writes'
import { createR2MediaStore, createSupabaseMediaStore } from './media'
import { createMediaPublication } from './media-publication'
import type { MediaPublication } from './media-publication'
import { createSiteSectionStore } from './site-section-store'
import { createSupabasePriceListStore } from './price-list'
import type { PriceListStore } from './price-list'
import { browserTrackingSession, createSupabaseSiteMetrics } from './site-metrics'
import type { SiteMetricsStore, TrackingSession } from './site-metrics'
import { createSupabaseSellerAccounts } from './sellers'
import type { SellerAccountsStore } from './sellers'
import { supabase } from './supabase'
import type { SiteSectionUpdate } from './site-settings'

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

export function createSupabaseBackend(
  client: SupabaseClient,
  storageOrigin: string,
  session: TrackingSession = browserTrackingSession,
  mediaOrigin: string | undefined = import.meta.env.VITE_MEDIA_ORIGIN,
): Backend {
  const catalog = createSupabaseCatalogStore(client)
  // The price list remembers the link and the metrics credit later events to it,
  // so both read and write the same tracking session.
  const priceList = createSupabasePriceListStore(client, session)
  const readReferencedMediaUrls = async () => {
    const [catalogUrls, priceListUrls] = await Promise.all([
      catalog.loadReferencedMediaUrls(),
      priceList.loadItemImages(),
    ])
    return [...catalogUrls, ...priceListUrls]
  }
  return {
    auth: createSupabaseAdminAuth(client),
    catalog,
    writes: createSupabaseCatalogWrites(client),
    siteSections: createSiteSectionStore(client),
    // With VITE_MEDIA_ORIGIN set (#102), media writes go to Cloudflare R2
    // through the Worker while the Supabase session still authorizes them;
    // everything else stays on Supabase until the #105 cutover.
    media: createMediaPublication(
      mediaOrigin
        ? createR2MediaStore(
            mediaOrigin,
            async () => (await client.auth.getSession()).data.session?.access_token ?? null,
          )
        : createSupabaseMediaStore(client),
      mediaOrigin ?? storageOrigin,
      readReferencedMediaUrls,
    ),
    priceList,
    metrics: createSupabaseSiteMetrics(client, session),
    sellers: createSupabaseSellerAccounts(client),
  }
}

let supabaseBackend: Backend | undefined

/** The production Backend: Supabase for data, Storage, auth and references. Created on first use. */
export function getSupabaseBackend(): Backend {
  supabaseBackend ??= createSupabaseBackend(
    supabase,
    new URL(import.meta.env.VITE_PUBLIC_SUPABASE_URL).origin,
  )
  return supabaseBackend
}
