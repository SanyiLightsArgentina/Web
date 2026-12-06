import { describe, expect, it, vi } from 'bun:test'
import type { Product } from '@/data/products'
import type { CatalogProduct, Category } from './catalog'
import paths from './optimized-image-paths.json'
import { presentProduct, productFacts, summarizeCatalog } from './product-presentation'

const origin = import.meta.env.VITE_PUBLIC_SUPABASE_URL
const root = `${origin}/storage/v1/object/public/product-images/`

const row = (overrides: Partial<CatalogProduct> = {}): CatalogProduct => ({
  id: 7,
  model: 'SPL 300/B',
  description: 'Cabezal móvil',
  category_id: 1,
  category_name: 'Cabezales',
  new: true,
  images: [`${root}${paths[0]}`],
  contents: ['https://example.com/manual.pdf'],
  videos: [],
  ...overrides,
})

describe('presentProduct', () => {
  it('presents the row with optimized images, label, counts and route', () => {
    expect(presentProduct(row())).toEqual({
      id: 7,
      model: 'SPL 300/B',
      description: 'Cabezal móvil',
      categoryId: 1,
      categoryLabel: 'Cabezales',
      cardImage: `${new URL(`${root}${paths[0]}`).href}/optimized-v1/card.webp`,
      thumbImage: `${new URL(`${root}${paths[0]}`).href}/optimized-v1/thumb.webp`,
      isNew: true,
      counts: { images: 1, contents: 1, videos: 0 },
      href: '/producto/SPL%20300%2FB',
    })
  })

  it('reuses the presentation of an unchanged row across a full admin list', () => {
    // More rows than the image URL cache can hold for card and thumb sizes.
    const list = Array.from({ length: 600 }, (_, index) =>
      row({ id: index, model: `M${index}`, images: [`${root}products/${index}.png`] }),
    )
    const first = list.map((product) => presentProduct(product))
    const NativeURL = globalThis.URL
    const parse = vi.fn((source: string, base?: string | URL) => new NativeURL(source, base))
    Reflect.set(globalThis, 'URL', parse)
    try {
      const second = list.map((product) => presentProduct(product))
      expect(parse).not.toHaveBeenCalled()
      second.forEach((presentation, index) => expect(presentation).toBe(first[index]))
    } finally {
      globalThis.URL = NativeURL
    }
  })

  it('labels from the Category join and presents a refetched row again', () => {
    const product = row()
    const first = presentProduct(product)
    expect(presentProduct(product)).toBe(first)
    expect(presentProduct(row({ category_name: '' })).categoryLabel).toBe('Sin categoría')

    const refetched = { ...product, images: [], new: false, category_name: 'Cabezales móviles' }
    const next = presentProduct(refetched)
    expect(next).not.toBe(first)
    expect(next).toMatchObject({
      categoryLabel: 'Cabezales móviles',
      cardImage: '',
      thumbImage: '',
      isNew: false,
      counts: { images: 0, contents: 1, videos: 0 },
    })
  })
})

describe('productFacts', () => {
  it('derives every flag from one row', () => {
    expect(productFacts(row({ images: ['a', 'b'], contents: ['a', 'b'], videos: ['v'] }))).toEqual({
      isNew: true,
      imageCount: 2,
      contentCount: 2,
      videoCount: 1,
      hasPrimaryImage: true,
      hasMultipleImages: true,
      hasMultipleContents: true,
      hasVideo: true,
      hasContent: true,
      isDescribed: true,
    })
  })

  it('treats missing arrays and descriptions as absent', () => {
    expect(productFacts({ model: 'X', description: '', category_id: 1, new: false })).toMatchObject(
      {
        imageCount: 0,
        contentCount: 0,
        videoCount: 0,
        hasPrimaryImage: false,
        hasMultipleImages: false,
        hasMultipleContents: false,
        hasVideo: false,
        hasContent: false,
        isDescribed: false,
        isNew: false,
      },
    )
  })
})

const product = (
  overrides: Partial<Product> & Pick<Product, 'model' | 'category_id'>,
): Product => ({
  description: '',
  new: false,
  ...overrides,
})

describe('summarizeCatalog', () => {
  it('collects every overview metric and the category distribution in one pass', () => {
    const categories: Array<Category> = [
      { id: 1, name: 'Moving Heads' },
      { id: 2, name: 'Lasers' },
      { id: 3, name: 'Empty' },
    ]
    const products: Array<Product> = [
      product({
        model: 'A',
        category_id: 1,
        description: 'A description',
        new: true,
        images: ['a.webp'],
        contents: ['manual.pdf', 'spec.png'],
        videos: ['https://youtu.be/aaaaaaaaaaa'],
      }),
      product({
        model: 'B',
        category_id: 1,
        contents: ['manual.pdf'],
      }),
      product({
        model: 'C',
        category_id: 2,
        description: 'C description',
        images: ['c1.webp', 'c2.webp'],
        videos: ['https://youtu.be/ccccccccccc'],
      }),
      product({
        model: 'D',
        category_id: 2,
        description: 'D description',
        new: true,
      }),
    ]

    expect(summarizeCatalog(products, categories)).toEqual({
      totalProducts: 4,
      newProducts: 2,
      productsWithVideo: 2,
      productsWithMultipleContents: 1,
      productsWithMultipleImages: 1,
      describedProducts: 3,
      productsWithPrimaryImage: 2,
      productsWithContent: 2,
      categoryStats: [
        { name: 'Moving Heads', count: 2, percentage: 50 },
        { name: 'Lasers', count: 2, percentage: 50 },
        { name: 'Empty', count: 0, percentage: 0 },
      ],
    })
  })

  it('reports zero percentages for an empty catalog while keeping every category', () => {
    const categories: Array<Category> = [{ id: 4, name: 'Only category' }]

    expect(summarizeCatalog([], categories)).toEqual({
      totalProducts: 0,
      newProducts: 0,
      productsWithVideo: 0,
      productsWithMultipleContents: 0,
      productsWithMultipleImages: 0,
      describedProducts: 0,
      productsWithPrimaryImage: 0,
      productsWithContent: 0,
      categoryStats: [{ name: 'Only category', count: 0, percentage: 0 }],
    })
  })

  it('skips holes in sparse catalogs like Array#filter did', () => {
    const products = new Array<Product>(3)
    products[0] = product({ model: 'A', category_id: 1, new: true })
    products[2] = product({ model: 'C', category_id: 1 })

    const summary = summarizeCatalog(products, [{ id: 1, name: 'Category' }])

    expect(summary.totalProducts).toBe(3)
    expect(summary.newProducts).toBe(1)
    expect(summary.categoryStats[0]).toEqual({
      name: 'Category',
      count: 2,
      percentage: (2 / 3) * 100,
    })
  })

  it('does not mutate the catalog or the category order', () => {
    const categories: Array<Category> = [
      { id: 2, name: 'Second' },
      { id: 1, name: 'First' },
    ]
    const products: Array<Product> = [
      product({ model: 'A', category_id: 1 }),
      product({ model: 'B', category_id: 2 }),
    ]

    summarizeCatalog(products, categories)

    expect(categories.map((category) => category.name)).toEqual(['Second', 'First'])
    expect(products.map((item) => item.model)).toEqual(['A', 'B'])
  })
})
