// One source of truth for page chunks: App renders these with lazy(), and links
// warm the same chunks on hover so the navigation paints from cache.
export const pageLoaders = {
  products: () => import('@/pages/Products'),
  productDetail: () => import('@/pages/ProductDetail'),
  notFound: () => import('@/pages/NotFound'),
  about: () => import('@/pages/About'),
  videos: () => import('@/pages/Videos'),
  support: () => import('@/pages/Support'),
  admin: () => import('@/pages/Admin'),
  sellers: () => import('@/pages/Sellers'),
  priceList: () => import('@/pages/PriceList'),
}

const byPrefix: Array<[string, () => Promise<object>]> = [
  ['/producto/', pageLoaders.productDetail],
  ['/productos', pageLoaders.products],
  ['/about', pageLoaders.about],
  ['/videos', pageLoaders.videos],
  ['/soporte', pageLoaders.support],
  ['/admin', pageLoaders.admin],
  ['/vendedores', pageLoaders.sellers],
  ['/lista/', pageLoaders.priceList],
]

/** Starts downloading the page for `path`, if a link is about to navigate there. */
export function prefetchRoute(path: string): void {
  const loader = byPrefix.find(([prefix]) => path.startsWith(prefix))?.[1]
  if (loader) {
    // A speculative failure must not surface before the visitor actually navigates.
    void loader().catch(() => {})
  }
}
