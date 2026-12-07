import { describe, expect, it } from 'bun:test'
import {
  applyCatalogQuery,
  catalogHref,
  catalogReturnHref,
  findProductByModel,
  joinCatalog,
  modelFromRoute,
  newProducts,
  orderCategories,
  paginate,
  parseCatalogQuery,
  productNavigation,
  productRoute,
  relatedProducts,
  updateCatalogQuery,
} from './catalog'

const categories = [
  { id: 1, name: 'Wash Light' },
  { id: 2, name: 'Moving Head' },
  { id: 3, name: 'Laser' },
]

describe('Ordering Categories', () => {
  it('places configured Categories first and sorts remaining Categories alphabetically', () => {
    expect(orderCategories(categories, [3, 1]).map((category) => category.name)).toEqual([
      'Laser',
      'Wash Light',
      'Moving Head',
    ])
    expect(orderCategories(categories).map((category) => category.name)).toEqual([
      'Laser',
      'Moving Head',
      'Wash Light',
    ])
  })

  it('leaves the original Category list untouched when ordering', () => {
    const snapshot = [...categories]
    orderCategories(categories, [3, 1])
    expect(categories).toEqual(snapshot)
  })
})

describe('Joining Products with Categories', () => {
  const joined = joinCatalog(
    [
      { model: 'A', description: '', category_id: 2, new: false },
      { model: 'B', description: '', category_id: 99, new: false },
    ],
    categories,
  )

  it('attaches each Product Category name and falls back when uncategorized', () => {
    expect(joined[0].category_name).toBe('Moving Head')
    expect(joined[1].category_name).toBe('Sin categoría')
  })
})

const queryCategories = [
  { id: 1, name: 'Moving Head' },
  { id: 2, name: 'Laser' },
]

describe('Reading catalog filter URLs', () => {
  it('reads active filters and defaults invalid page numbers to page 1', () => {
    expect(parseCatalogQuery(new URLSearchParams('q=lamp&nuevos=1&pagina=2.9'))).toEqual({
      text: 'lamp',
      categoryName: '',
      onlyNew: true,
      page: 2,
    })
    for (const page of ['Infinity', '-1', '0', 'bad']) {
      expect(parseCatalogQuery(new URLSearchParams({ pagina: page })).page).toBe(1)
    }
  })
})

describe('Updating catalog filter URLs', () => {
  it('resets pagination when changing filters while preserving filters when changing pages', () => {
    const filtered = updateCatalogQuery(new URLSearchParams('q=led&pagina=2'), { q: 'wash' })
    expect(filtered.toString()).toBe('q=wash')
    const paged = updateCatalogQuery(new URLSearchParams('q=led&pagina=2'), { pagina: 3 })
    expect(paged.toString()).toBe('q=led&pagina=3')
  })

  it('omits cleared filters and page 1 from the catalog URL', () => {
    const next = updateCatalogQuery(new URLSearchParams('categoria=Laser&nuevos=1&pagina=2'), {
      categoria: '',
      nuevos: false,
      pagina: 1,
    })
    expect(next.toString()).toBe('')
  })
})

const models = (result: Array<{ model: string }>) => result.map((product) => product.model)

describe('Filtering and searching the catalog', () => {
  const catalog = [
    { model: 'SPL-LED-800', description: 'LED moving head', category_id: 1, new: true },
    { model: 'SPL-COB-200', description: 'Wash light cob', category_id: 2, new: false },
    { model: 'ab', description: 'cd', category_id: 1, new: false },
    { model: 'LED-1', description: 'first', category_id: 2, new: true },
  ]

  it('returns an independent copy of the catalog when no filters are active', () => {
    const all = applyCatalogQuery(catalog)
    expect(all).toEqual(catalog)
    expect(all).not.toBe(catalog)
  })
  it('matches Product model and description case-insensitively with trimmed input', () => {
    expect(models(applyCatalogQuery(catalog, { text: ' LED ' }))).toEqual(['SPL-LED-800', 'LED-1'])
    expect(models(applyCatalogQuery(catalog, { text: 'wash' }))).toEqual(['SPL-COB-200'])
  })
  it('does not match search terms spanning across model and description boundaries', () => {
    for (const text of ['bc', 'b\u0000c', 'ab cd']) {
      expect(applyCatalogQuery(catalog, { text })).toEqual([])
    }
  })
  it('matches Category names literally without special-casing "Todos"', () => {
    expect(applyCatalogQuery(catalog, { categoryName: 'Todos' }, queryCategories)).toEqual([])
    expect(
      models(
        applyCatalogQuery(
          catalog,
          { categoryName: 'Shared' },
          queryCategories.map((c) => ({ ...c, name: 'Shared' })),
        ),
      ),
    ).toEqual(models(catalog))
  })
  it('combines text search, Category, and new-only filters as the catalog updates', () => {
    expect(
      models(applyCatalogQuery(catalog, { text: 'led', categoryId: 1, onlyNew: true })),
    ).toEqual(['SPL-LED-800'])
    const next = [...catalog, { model: 'LED-2', description: '', category_id: 1, new: true }]
    expect(models(applyCatalogQuery(next, { text: 'led', categoryId: 1 }))).toEqual([
      'SPL-LED-800',
      'LED-2',
    ])
  })
})

describe('Selecting featured and related Products', () => {
  const catalog = Array.from({ length: 40 }, (_, index) => ({
    model: `LED-${index}`,
    description: '',
    category_id: (index % 4) + 1,
    new: index < 12,
  }))

  it('lists new Products in catalog order and honors an optional limit', () => {
    expect(newProducts(catalog)).toHaveLength(12)
    expect(models(newProducts(catalog, 3))).toEqual(['LED-0', 'LED-1', 'LED-2'])
    expect(newProducts(catalog, 3)[0]).toBe(catalog[0])
    expect(newProducts(catalog, 0)).toEqual([])
  })
  it('stops scanning the catalog once enough new Products are found', () => {
    const input = [...catalog]
    Object.defineProperty(input, 20, {
      get() {
        throw new Error('Unneeded product inspected')
      },
    })
    expect(models(newProducts(input, 3))).toEqual(['LED-0', 'LED-1', 'LED-2'])
  })
  it('finds related Products in the same Category while excluding the current Product', () => {
    expect(models(relatedProducts(catalog, catalog[0], 3))).toEqual(['LED-4', 'LED-8', 'LED-12'])
    expect(models(relatedProducts([catalog[0], catalog[0], catalog[4]], catalog[0], 3))).toEqual([
      'LED-4',
    ])
    expect(relatedProducts(catalog, undefined, 3)).toEqual([])
    expect(relatedProducts(catalog, { ...catalog[0], category_id: 0 }, 3)).toEqual([])
  })
})

describe('Paginating catalog results', () => {
  it('clamps out-of-range page requests and calculates the visible item window', () => {
    const items = Array.from({ length: 25 }, (_, index) => index)
    expect(paginate(items, 2, 10)).toMatchObject({
      page: 2,
      totalPages: 3,
      total: 25,
      start: 10,
      end: 20,
    })
    expect(paginate(items, 99, 10)).toMatchObject({ page: 3, start: 20, end: 25 })
    expect(paginate(items, 0, 10).page).toBe(1)
  })
})

describe('Product page URLs', () => {
  it('encodes and decodes Product models containing spaces, slashes, and percent signs', () => {
    for (const model of ['SPL LED/800', 'SPL-LED-800', '100% LED']) {
      expect(modelFromRoute(productRoute(model))).toBe(model)
    }
    expect(modelFromRoute('/productos')).toBeNull()
    expect(modelFromRoute('/producto/')).toBeNull()
  })
})

describe('Category filter links', () => {
  it('distinguishes the unfiltered catalog from a Category literally named "Todos"', () => {
    expect(catalogHref()).toBe('/productos')
    expect(catalogHref('Todos')).toBe('/productos?categoria=Todos')
    expect(catalogHref('Moving Head')).toBe('/productos?categoria=Moving+Head')
  })
})

describe('Returning to the filtered catalog from a Product', () => {
  it('preserves the filtered catalog return link across Product and related Product visits', () => {
    const origin = '/productos?categoria=Moving+Head&q=LED&pagina=2'
    const first = productNavigation(
      { pathname: '/productos', search: origin.slice('/productos'.length) },
      '/producto/Lamp',
    )
    expect(first).toEqual({ to: '/producto/Lamp', state: { catalogUrl: origin } })
    const related = productNavigation(
      { pathname: first.to, search: '', state: first.state },
      '/producto/Other',
    )
    expect(catalogReturnHref({ pathname: related.to, search: '', state: related.state })).toBe(
      origin,
    )
  })

  it('falls back to the unfiltered catalog on direct entry or untrusted return destinations', () => {
    for (const state of [
      undefined,
      null,
      1,
      'invalid',
      {},
      { catalogUrl: 5 },
      { catalogUrl: 'https://evil.test' },
      { catalogUrl: '//evil.test' },
      { catalogUrl: '/productos-otro' },
      { catalogUrl: '/admin' },
    ]) {
      expect(catalogReturnHref({ pathname: '/producto/Lamp', search: '', state })).toBe(
        '/productos',
      )
    }
    expect(productNavigation({ pathname: '/', search: '' }, '/producto/Lamp').state).toEqual({
      catalogUrl: '/productos',
    })
  })
})

describe('Finding a Product by URL model', () => {
  const [decoded, raw, duplicate, malformed] = joinCatalog(
    ['SPL 800', 'SPL%20800', 'SPL 800', '%E0%A4%A'].map((model, index) => ({
      model,
      description: String(index),
      category_id: 1,
      new: false,
    })),
    categories,
  )

  it('prefers whichever matching raw or decoded Product appears first in the catalog', () => {
    expect(findProductByModel([decoded, raw], raw.model)).toBe(decoded)
    expect(findProductByModel([raw, decoded], raw.model)).toBe(raw)
  })

  it('returns the first matching Product on duplicates and tolerates malformed URL encoding', () => {
    const snapshot = [decoded, duplicate, malformed]
    expect(findProductByModel(snapshot, decoded.model)).toBe(decoded)
    expect(findProductByModel(snapshot, malformed.model)).toBe(malformed)
  })
})
