import type { Product } from '@/data/products'
import type { Category } from '@/lib/catalog'
import type { SiteSettings } from '@/lib/site-settings'

/** Everything the public site reads, behind one adapter seam. */
export interface CatalogReadStore {
  /** `fresh` skips any HTTP cache in front of the Backend. */
  loadProducts(options?: { fresh?: boolean }): Promise<Array<Product>>
  loadProductDetail?: (model: string) => Promise<Pick<Product, 'technical_description'> | null>
  loadCategories(): Promise<Array<Category>>
  loadSiteSettings(): Promise<SiteSettings>
}
