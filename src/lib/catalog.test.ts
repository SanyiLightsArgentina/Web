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

describe('orderCategories', () => {
  it('applies the configured order and keeps the rest alphabetical', () => {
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

  it('does not mutate the query snapshot', () => {
    const snapshot = [...categories]
    orderCategories(categories, [3, 1])
    expect(categories).toEqual(snapshot)
  })
})

describe('joinCatalog', () => {
  const joined = joinCatalog(
    [
      { model: 'A', description: '', category_id: 2, new: false },
      { model: 'B', description: '', category_id: 99, new: false },
    ],
    categories,
  )

  it('resolves the label with a safe fallback', () => {
    expect(joined[0].category_name).toBe('Moving Head')
    expect(joined[1].category_name).toBe('Sin categoría')
  })

  it('decodes route segments and keeps malformed ones intact', () => {
    expect(findProductByModel(joined, 'A')?.model).toBe('A')
    expect(findProductByModel(joined, 'SPL%2DLED%2D800')).toBeUndefined()
    expect(findProductByModel(joined, '%E0%A4%A')).toBeUndefined()

    const encoded = joinCatalog(
      [{ model: 'SPL LED 800', description: '', category_id: 1, new: false }],
      categories,
    )
    expect(findProductByModel(encoded, encodeURIComponent('SPL LED 800'))?.model).toBe(
      'SPL LED 800',
    )
  })
})

const queryCategories = [
  { id: 1, name: 'Moving Head' },
  { id: 2, name: 'Laser' },
]
const products = [
  {
    model: 'A',
    description: 'LED',
    category_id: 1,
    new: true,
    contents: ['https://example.com/manual.pdf'],
  },
  { model: 'B', description: 'Beam', category_id: 2, new: false },
  { model: 'C', description: 'LED wash', category_id: 1, new: false },
]

describe('parseCatalogQuery', () => {
  it('reads filters and accepts only finite positive page numbers', () => {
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

describe('updateCatalogQuery', () => {
  it('drops the page on a filter change and keeps filters on a page change', () => {
    const filtered = updateCatalogQuery(new URLSearchParams('q=led&pagina=2'), { q: 'wash' })
    expect(filtered.toString()).toBe('q=wash')
    const paged = updateCatalogQuery(new URLSearchParams('q=led&pagina=2'), { pagina: 3 })
    expect(paged.toString()).toBe('q=led&pagina=3')
  })

  it('removes an empty filter and the first page', () => {
    const next = updateCatalogQuery(new URLSearchParams('categoria=Laser&nuevos=1&pagina=2'), {
      categoria: '',
      nuevos: false,
      pagina: 1,
    })
    expect(next.toString()).toBe('')
  })
})

const models = (result: Array<{ model: string }>) => result.map((product) => product.model)

describe('applyCatalogQuery', () => {
  it('filters by text, category name or id, and new-only status', () => {
    expect(applyCatalogQuery(products, { text: 'led' }).map((product) => product.model)).toEqual([
      'A',
      'C',
    ])
    expect(
      applyCatalogQuery(products, { categoryName: 'Laser' }, queryCategories).map(
        (product) => product.model,
      ),
    ).toEqual(['B'])
    expect(
      applyCatalogQuery(products, { categoryId: 1, onlyNew: true }).map((product) => product.model),
    ).toEqual(['A'])
  })
})

describe('applyCatalogQuery: text search', () => {
  const catalog = [
    { model: 'SPL-LED-800', description: 'LED moving head', category_id: 1, new: true },
    { model: 'SPL-COB-200', description: 'Wash light cob', category_id: 2, new: false },
    { model: 'ab', description: 'cd', category_id: 1, new: false },
    { model: 'LED-1', description: 'first', category_id: 2, new: true },
  ]

  it('returns a copy of the catalog when nothing filters', () => {
    const all = applyCatalogQuery(catalog)
    expect(all).toEqual(catalog)
    expect(all).not.toBe(catalog)
  })
  it('searches model and description case-insensitively and trims the query', () => {
    expect(models(applyCatalogQuery(catalog, { text: ' LED ' }))).toEqual(['SPL-LED-800', 'LED-1'])
    expect(models(applyCatalogQuery(catalog, { text: 'wash' }))).toEqual(['SPL-COB-200'])
  })
  it('never matches across the model and description', () => {
    for (const text of ['bc', 'b\u0000c', 'ab cd']) {
      expect(applyCatalogQuery(catalog, { text })).toEqual([])
    }
  })
  it('treats category names literally and matches every Category with that name', () => {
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
  it('combines search, category and new-only, and reuses the snapshot as it grows', () => {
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

describe('newProducts and relatedProducts', () => {
  const catalog = Array.from({ length: 40 }, (_, index) => ({
    model: `LED-${index}`,
    description: '',
    category_id: (index % 4) + 1,
    new: index < 12,
  }))

  it('lists new Products in catalog order, all by default, preserving identity', () => {
    expect(newProducts(catalog)).toHaveLength(12)
    expect(models(newProducts(catalog, 3))).toEqual(['LED-0', 'LED-1', 'LED-2'])
    expect(newProducts(catalog, 3)[0]).toBe(catalog[0])
    expect(newProducts(catalog, 0)).toEqual([])
  })
  it('stops reading the catalog once the limit is reached', () => {
    const input = [...catalog]
    Object.defineProperty(input, 20, {
      get() {
        throw new Error('Unneeded product inspected')
      },
    })
    expect(models(newProducts(input, 3))).toEqual(['LED-0', 'LED-1', 'LED-2'])
  })
  it('relates Products by Category, excluding the Product itself', () => {
    expect(models(relatedProducts(catalog, catalog[0], 3))).toEqual(['LED-4', 'LED-8', 'LED-12'])
    expect(models(relatedProducts([catalog[0], catalog[0], catalog[4]], catalog[0], 3))).toEqual([
      'LED-4',
    ])
    expect(relatedProducts(catalog, undefined, 3)).toEqual([])
    expect(relatedProducts(catalog, { ...catalog[0], category_id: 0 }, 3)).toEqual([])
  })
})

describe('paginate', () => {
  it('clamps the requested page and reports the window', () => {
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

describe('Product route', () => {
  it('round-trips models with spaces and slashes', () => {
    for (const model of ['SPL LED/800', 'SPL-LED-800', '100% LED']) {
      expect(modelFromRoute(productRoute(model))).toBe(model)
    }
    expect(modelFromRoute('/productos')).toBeNull()
    expect(modelFromRoute('/producto/')).toBeNull()
  })
})

describe('catalogHref', () => {
  it('distinguishes all products from a category named Todos', () => {
    expect(catalogHref()).toBe('/productos')
    expect(catalogHref('Todos')).toBe('/productos?categoria=Todos')
    expect(catalogHref('Moving Head')).toBe('/productos?categoria=Moving+Head')
  })
})

describe('catalogReturnHref and productNavigation', () => {
  it('carries the filtered catalog origin through Product entry and related Products', () => {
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

  it('falls back to the catalog for direct Product entry or invalid origin state', () => {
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

describe('findProductByModel', () => {
  const [decoded, raw, duplicate, malformed] = joinCatalog(
    ['SPL 800', 'SPL%20800', 'SPL 800', '%E0%A4%A'].map((model, index) => ({
      model,
      description: String(index),
      category_id: 1,
      new: false,
    })),
    categories,
  )

  it('chooses the earlier raw or decoded product in each snapshot', () => {
    expect(findProductByModel([decoded, raw], raw.model)).toBe(decoded)
    expect(findProductByModel([raw, decoded], raw.model)).toBe(raw)
  })

  it('keeps the first duplicate and accepts literal malformed encoding', () => {
    const snapshot = [decoded, duplicate, malformed]
    expect(findProductByModel(snapshot, decoded.model)).toBe(decoded)
    expect(findProductByModel(snapshot, malformed.model)).toBe(malformed)
  })
})
