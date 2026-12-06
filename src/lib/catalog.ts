import type { Product } from '@/data/products'
import type { HistoryState } from '@tanstack/react-router'

export const UNCATEGORIZED_LABEL = 'Sin categoría'

export interface Category {
  id: number
  name: string
  created_at?: string
  updated_at?: string
}

export interface CatalogProduct extends Product {
  category_name: string
}

/**
 * Applies the admin-defined order, then falls back to alphabetical for any
 * category that is not in the order list. Does not mutate the query snapshot.
 */
export function orderCategories(
  categories: ReadonlyArray<Category>,
  categoryOrder: ReadonlyArray<number> = [],
): Array<Category> {
  const position = new Map(categoryOrder.map((id, index) => [id, index]))
  return [...categories].sort((a, b) => {
    const aIndex = position.get(a.id)
    const bIndex = position.get(b.id)
    if (aIndex === undefined && bIndex === undefined) {
      return a.name.localeCompare(b.name)
    }
    if (aIndex === undefined) {
      return 1
    }
    if (bIndex === undefined) {
      return -1
    }
    return aIndex - bIndex
  })
}

export function joinCatalog(
  products: ReadonlyArray<Product>,
  categories: ReadonlyArray<Category>,
): Array<CatalogProduct> {
  const nameById = new Map(categories.map((category) => [category.id, category.name]))
  return products.map((product) => ({
    ...product,
    category_name: nameById.get(product.category_id) ?? UNCATEGORIZED_LABEL,
  }))
}

type ModelIndex = Map<string, { product: CatalogProduct; index: number }>

// Catalog queries replace their snapshots, so each array can own one index.
const modelIndexes = new WeakMap<ReadonlyArray<CatalogProduct>, ModelIndex>()

function getModelIndex(products: ReadonlyArray<CatalogProduct>): ModelIndex {
  const cached = modelIndexes.get(products)
  if (cached) {
    return cached
  }

  const models: ModelIndex = new Map()
  products.forEach((product, index) => {
    if (!models.has(product.model)) {
      models.set(product.model, { product, index })
    }
  })
  modelIndexes.set(products, models)
  return models
}

export function findProductByModel(
  products: ReadonlyArray<CatalogProduct>,
  model: string,
): CatalogProduct | undefined {
  let decoded = model
  if (model.includes('%')) {
    try {
      decoded = decodeURIComponent(model)
    } catch {
      // Keep the raw segment when it is not valid percent-encoding.
    }
  }
  // Router params arrive decoded; Hero routes arrive encoded. Accept either.
  const models = getModelIndex(products)
  const raw = models.get(model)
  if (decoded === model) {
    return raw?.product
  }

  const match = models.get(decoded)
  if (!raw || (match && match.index < raw.index)) {
    return match?.product
  }
  return raw.product
}

/** The catalog query as the page understands it, independent of URL spelling. */
export interface CatalogQuery {
  text: string
  categoryName: string
  onlyNew: boolean
  page: number
}

export interface CatalogFilter {
  text?: string
  categoryName?: string
  categoryId?: number | null
  onlyNew?: boolean
}

export type CatalogQueryPatch = Partial<{
  q: string
  categoria: string
  nuevos: boolean
  pagina: number
}>

const PER_PAGE = 20

export function parseCatalogQuery(params: URLSearchParams): CatalogQuery {
  const page = Number(params.get('pagina'))
  return {
    text: params.get('q') ?? '',
    categoryName: params.get('categoria') ?? '',
    onlyNew: params.get('nuevos') === '1',
    page: Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1,
  }
}

/**
 * Applies one filter transition. Any filter change drops the page number so
 * the next render starts at page 1; a page change keeps the filters.
 */
export function updateCatalogQuery(
  params: URLSearchParams,
  patch: CatalogQueryPatch,
): URLSearchParams {
  const next = new URLSearchParams(params)
  if (patch.q !== undefined) {
    setOrDelete(next, 'q', patch.q)
  }
  if (patch.categoria !== undefined) {
    setOrDelete(next, 'categoria', patch.categoria)
  }
  if (patch.nuevos !== undefined) {
    if (patch.nuevos) {
      next.set('nuevos', '1')
    } else {
      next.delete('nuevos')
    }
  }
  if (patch.pagina !== undefined) {
    if (patch.pagina > 1) {
      next.set('pagina', String(Math.floor(patch.pagina)))
    } else {
      next.delete('pagina')
    }
  } else if (patch.q !== undefined || patch.categoria !== undefined || patch.nuevos !== undefined) {
    next.delete('pagina')
  }
  return next
}

function setOrDelete(params: URLSearchParams, key: string, value: string): void {
  if (value) {
    params.set(key, value)
  } else {
    params.delete(key)
  }
}

// Products come from react-query and the array keeps its identity between
// renders, so the lowercase search text is derived once per catalog snapshot.
const searchTextByProducts = new WeakMap<
  ReadonlyArray<Product>,
  Array<{ model: string; description: string }>
>()

function searchText(products: ReadonlyArray<Product>) {
  let texts = searchTextByProducts.get(products)
  if (!texts) {
    texts = products.map((product) => ({
      model: product.model.toLowerCase(),
      description: (product.description ?? '').toLowerCase(),
    }))
    searchTextByProducts.set(products, texts)
  }
  return texts
}

/**
 * The Products matching a filter, in catalog order. Text matches the model or
 * the description (never across both), case-insensitively; a category name
 * matches every Category with that name. Returns a new array.
 */
export function applyCatalogQuery<T extends Product>(
  products: ReadonlyArray<T>,
  filter: CatalogFilter = {},
  categories: ReadonlyArray<Category> = [],
): Array<T> {
  const text = (filter.text ?? '').trim().toLowerCase()
  const categoryName = filter.categoryName ?? ''
  const categoryIds =
    filter.categoryId !== null && filter.categoryId !== undefined
      ? new Set([filter.categoryId])
      : categoryName
        ? new Set(
            categories.flatMap((category) => (category.name === categoryName ? [category.id] : [])),
          )
        : null

  // The unfiltered catalog is the most common state; avoid walking it at all.
  if (!text && !categoryIds && !filter.onlyNew) {
    return products.slice()
  }

  const texts = text ? searchText(products) : null
  return products.filter(
    (product, index) =>
      (!filter.onlyNew || product.new) &&
      (!categoryIds || categoryIds.has(product.category_id)) &&
      (!texts || texts[index].model.includes(text) || texts[index].description.includes(text)),
  )
}

/** The first `limit` Products matching `keep`, in catalog order; stops reading once full. */
function firstMatching<T>(
  products: ReadonlyArray<T>,
  limit: number,
  keep: (product: T) => boolean,
): Array<T> {
  const matches: Array<T> = []
  for (const product of products) {
    if (matches.length >= limit) {
      break
    }
    if (keep(product)) {
      matches.push(product)
    }
  }
  return matches
}

/** New Products in catalog order (newest first), up to `limit`. */
export function newProducts<T extends Product>(
  products: ReadonlyArray<T>,
  limit = Infinity,
): Array<T> {
  return firstMatching(products, limit, (product) => product.new === true)
}

/** Other Products in the same Category as `product`, in catalog order, up to `limit`. */
export function relatedProducts<T extends Product>(
  products: ReadonlyArray<T>,
  product: Product | undefined,
  limit: number,
): Array<T> {
  if (!product?.category_id) {
    return []
  }
  return firstMatching(
    products,
    limit,
    (other) => other.category_id === product.category_id && other.model !== product.model,
  )
}

export interface Page<T> {
  items: Array<T>
  page: number
  totalPages: number
  total: number
  start: number
  end: number
}

/** One clamp for every caller; the page number never leaves the valid range. */
export function paginate<T>(
  items: ReadonlyArray<T>,
  requestedPage: number,
  perPage = PER_PAGE,
): Page<T> {
  const total = items.length
  const size = Math.max(1, Math.floor(perPage) || PER_PAGE)
  const totalPages = Math.max(1, Math.ceil(total / size))
  const page = Math.min(Math.max(1, Math.floor(requestedPage) || 1), totalPages)
  const start = (page - 1) * size
  return {
    items: items.slice(start, start + size),
    page,
    totalPages,
    total,
    start,
    end: Math.min(start + size, total),
  }
}

export function productRoute(model: string): string {
  return `/producto/${encodeURIComponent(model)}`
}

export function modelFromRoute(route: string): string | null {
  const prefix = '/producto/'
  if (!route.startsWith(prefix)) {
    return null
  }
  const encoded = route.slice(prefix.length).split(/[?#]/)[0]
  if (!encoded) {
    return null
  }
  try {
    return decodeURIComponent(encoded)
  } catch {
    return encoded
  }
}

/** Category absence means all products; display labels are never sentinels. */
export function catalogHref(categoryName: string | null = null): string {
  const query = updateCatalogQuery(new URLSearchParams(), {
    categoria: categoryName ?? '',
  }).toString()
  return query ? `/productos?${query}` : '/productos'
}

type CatalogLocation = { pathname: string; search: string; state?: unknown }

/** Return context survives every Product entry point, but never points outside the catalog. */
export function catalogReturnHref(location: CatalogLocation): string {
  if (location.pathname === '/productos') {
    return location.pathname + location.search
  }
  const state = location.state
  const origin =
    state && typeof state === 'object' && 'catalogUrl' in state ? state.catalogUrl : null
  return typeof origin === 'string' && /^\/productos(?:\?[^#]*)?$/.test(origin)
    ? origin
    : catalogHref()
}

export interface ProductNavigation {
  to: string
  state: HistoryState & { catalogUrl: string }
}

export function productNavigation(location: CatalogLocation, href: string): ProductNavigation {
  return { to: href, state: { catalogUrl: catalogReturnHref(location) } }
}
