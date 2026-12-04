import type { SupabaseClient } from '@supabase/supabase-js'
import type { Product } from '@/data/products'
import type { Category } from '@/lib/catalog'
import { siteMediaUrls } from '@/lib/site-settings'
import type { SiteSettings } from '@/lib/site-settings'
import { publishedProductMedia } from './product-media'
import { createSiteSectionStore } from './site-section-store'

/** Everything the public site reads, behind one adapter seam. */
export interface CatalogReadStore {
  loadProducts(): Promise<Array<Product>>
  loadCategories(): Promise<Array<Category>>
  loadSiteSettings(): Promise<SiteSettings>
}

type ProductMediaRow = Pick<Product, 'images' | 'contents' | 'videos'>

export function createSupabaseCatalogStore(client: SupabaseClient) {
  const siteSections = createSiteSectionStore(client)
  const loadSiteSettings = () => siteSections.load()
  async function loadProductMedia(): Promise<Array<ProductMediaRow>> {
    const { data, count, error } = await client
      .from('products')
      .select('images, contents, videos', { count: 'exact' })
      .returns<Array<ProductMediaRow>>()
    // Cleanup needs a complete reference set, even when the catalog read is capped.
    if (error || !data || data.length !== count) {
      throw new Error('No se pudieron verificar los archivos en uso')
    }
    return data
  }

  return {
    async loadProducts() {
      const { data, error } = await client
        .from('products')
        .select('*')
        .order('created_at', { ascending: false })
        .returns<Array<Product>>()

      if (error) {
        throw new Error('No se pudieron cargar los productos')
      }
      return data ?? []
    },

    async loadCategories() {
      const { data, error } = await client
        .from('categories')
        .select('*')
        .order('name', { ascending: true })
        .returns<Array<Category>>()

      if (error) {
        throw new Error('No se pudieron cargar las categorías')
      }
      return data ?? []
    },

    loadSiteSettings,

    loadProductMedia,

    /** Every media URL any Product or Site section references, for safe retirement. */
    async loadReferencedMediaUrls(): Promise<Array<string>> {
      const [products, settings] = await Promise.all([loadProductMedia(), loadSiteSettings()])
      return [...products.flatMap(publishedProductMedia), ...siteMediaUrls(settings)]
    },
  } satisfies CatalogReadStore & {
    loadProductMedia(): Promise<Array<ProductMediaRow>>
    loadReferencedMediaUrls(): Promise<Array<string>>
  }
}
