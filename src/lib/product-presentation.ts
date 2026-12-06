import type { Product } from '@/data/products'
import { UNCATEGORIZED_LABEL, productRoute } from '@/lib/catalog'
import type { CatalogProduct, Category } from '@/lib/catalog'
import { primaryProductImage } from '@/lib/product-images'

/** Counts and flags derived from a Product row; the admin overview tallies these. */
export interface ProductFacts {
  isNew: boolean
  imageCount: number
  contentCount: number
  videoCount: number
  hasPrimaryImage: boolean
  hasMultipleImages: boolean
  hasMultipleContents: boolean
  hasVideo: boolean
  hasContent: boolean
  isDescribed: boolean
}

/** The fields every Product surface renders. Cards receive this instead of rows. */
export interface ProductPresentation {
  id?: number
  model: string
  description: string
  categoryId: number
  categoryLabel: string
  cardImage: string
  thumbImage: string
  isNew: boolean
  counts: { images: number; contents: number; videos: number }
  href: string
}

export function productFacts(product: Product): ProductFacts {
  const imageCount = product.images?.length ?? 0
  const contentCount = product.contents?.length ?? 0
  const videoCount = product.videos?.length ?? 0
  return {
    isNew: product.new,
    imageCount,
    contentCount,
    videoCount,
    hasPrimaryImage: imageCount > 0,
    hasMultipleImages: imageCount > 1,
    hasMultipleContents: contentCount > 1,
    hasVideo: videoCount > 0,
    hasContent: contentCount > 0,
    isDescribed: Boolean(product.description),
  }
}

// Catalog rows keep their identity for a whole query snapshot (the Category
// join produces new rows when Categories change), and the admin list
// re-presents every row on each render. Its card and thumb URLs outnumber the
// bounded image URL cache, so remember the presentation per row instead;
// entries are released together with the snapshot.
const presentationByProduct = new WeakMap<CatalogProduct, ProductPresentation>()

/** Present a joined catalog row: Category label, served image URLs, counts and route. */
export function presentProduct(product: CatalogProduct): ProductPresentation {
  const cached = presentationByProduct.get(product)
  if (cached) {
    return cached
  }
  const facts = productFacts(product)
  const presentation: ProductPresentation = {
    id: product.id,
    model: product.model,
    description: product.description,
    categoryId: product.category_id,
    categoryLabel: product.category_name || UNCATEGORIZED_LABEL,
    cardImage: primaryProductImage(product, 'card'),
    thumbImage: primaryProductImage(product, 'thumb'),
    isNew: facts.isNew,
    counts: { images: facts.imageCount, contents: facts.contentCount, videos: facts.videoCount },
    href: productRoute(product.model),
  }
  presentationByProduct.set(product, presentation)
  return presentation
}

export interface ProductDownload {
  readonly href: string
  readonly kind: 'pdf' | 'image' | 'file'
  readonly format: string
}

/** Published Product documents that can be opened from either public page. */
export function productDownloads(contents?: ReadonlyArray<string> | null): Array<ProductDownload> {
  return (contents ?? []).flatMap((href): Array<ProductDownload> => {
    let url: URL
    try {
      url = new URL(href)
    } catch {
      return []
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return []
    }

    const path = url.pathname.split('/').pop() ?? ''
    let filename = path
    try {
      filename = decodeURIComponent(path)
    } catch {
      // An unrecognized filename does not make an otherwise valid URL unusable.
    }

    const extension = filename.match(/\.([a-z\d]{1,5})$/i)?.[1]?.toLowerCase()
    const kind =
      extension === 'pdf'
        ? 'pdf'
        : extension && ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(extension)
          ? 'image'
          : 'file'
    return [{ href, kind, format: extension?.toUpperCase() ?? 'ARCHIVO' }]
  })
}

export interface CategoryStat {
  name: string
  count: number
  percentage: number
}

export interface CatalogSummary {
  totalProducts: number
  newProducts: number
  productsWithVideo: number
  productsWithMultipleContents: number
  productsWithMultipleImages: number
  describedProducts: number
  productsWithPrimaryImage: number
  productsWithContent: number
  categoryStats: Array<CategoryStat>
}

/**
 * The admin overview needs several independent catalog counts. They are
 * collected in one pass over one Product facts value, including the
 * per-category distribution.
 */
export function summarizeCatalog(
  products: ReadonlyArray<Product>,
  categories: ReadonlyArray<Category>,
): CatalogSummary {
  const categoryCounts = new Map<number, number>()
  let newProducts = 0
  let productsWithVideo = 0
  let productsWithMultipleContents = 0
  let productsWithMultipleImages = 0
  let describedProducts = 0
  let productsWithPrimaryImage = 0
  let productsWithContent = 0

  for (let index = 0; index < products.length; index += 1) {
    // Match Array#filter, which skips holes in sparse arrays.
    if (!(index in products)) {
      continue
    }
    const facts = productFacts(products[index])
    if (facts.isNew) {
      newProducts += 1
    }
    if (facts.hasVideo) {
      productsWithVideo += 1
    }
    if (facts.hasMultipleContents) {
      productsWithMultipleContents += 1
    }
    if (facts.hasMultipleImages) {
      productsWithMultipleImages += 1
    }
    if (facts.isDescribed) {
      describedProducts += 1
    }
    if (facts.hasPrimaryImage) {
      productsWithPrimaryImage += 1
    }
    if (facts.hasContent) {
      productsWithContent += 1
    }
    const categoryId = products[index].category_id
    categoryCounts.set(categoryId, (categoryCounts.get(categoryId) ?? 0) + 1)
  }

  const totalProducts = products.length
  const categoryStats = categories.map((category) => {
    const count = categoryCounts.get(category.id) ?? 0
    return {
      name: category.name,
      count,
      percentage: totalProducts > 0 ? (count / totalProducts) * 100 : 0,
    }
  })

  return {
    totalProducts,
    newProducts,
    productsWithVideo,
    productsWithMultipleContents,
    productsWithMultipleImages,
    describedProducts,
    productsWithPrimaryImage,
    productsWithContent,
    categoryStats,
  }
}
