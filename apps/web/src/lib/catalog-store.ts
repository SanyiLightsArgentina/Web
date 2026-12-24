import type { Product, Category } from '@sanyi/core/catalog'
import type { SiteSettings } from '@sanyi/core/site-settings'

/** Everything the public site reads, behind one adapter seam. */
export interface CatalogReadStore {
  /** `fresh` skips any HTTP cache in front of the Backend. */
  loadProducts(options?: { fresh?: boolean }): Promise<Array<Product>>
  loadProductDetail?: (model: string) => Promise<Pick<Product, 'technical_description'> | null>
  loadCategories(): Promise<Array<Category>>
  loadSiteSettings(): Promise<SiteSettings>
}
