import { useMemo } from 'react'
import { useQuery, useSuspenseQueries } from '@tanstack/react-query'
import { useBackend } from '@/hooks/use-backend'
import {
  siteSettingsQueryOptions,
  productsQueryOptions,
  productDetailQueryOptions,
  categoriesQueryOptions,
} from '@/lib/query-options'
import { useSiteSettings } from '@/hooks/use-site-settings'
import type { Category, Product } from '@sanyi/core/catalog'
import { joinCatalog, orderCategories } from '@/lib/catalog'
import type { CatalogProduct } from '@/lib/catalog'

interface Catalog {
  products: Array<CatalogProduct>
  categories: Array<Category>
  isLoaded: boolean
  categoryOrderReady: boolean
  error: Error | null
  refetch: () => void
}

interface Categories {
  categories: Array<Category>
  isLoaded: boolean
  error: Error | null
  refetch: () => void
}

function joinedCatalog(products: ReadonlyArray<Product>, categories: ReadonlyArray<Category>) {
  return { products: joinCatalog(products, categories), categories: [...categories] }
}

/**
 * The single read interface for the catalog. Screens get products already
 * joined to their category and categories already in the admin-defined order.
 * It reads through the Backend in scope, so tests cross the same seam as production.
 */
export function useCatalog(): Catalog {
  const backend = useBackend()
  const settingsQuery = useSiteSettings()
  const { settings } = settingsQuery

  const productsQuery = useQuery(productsQueryOptions(backend))
  const categoriesQuery = useQuery(categoriesQueryOptions(backend))

  const categories = useMemo(
    () => orderCategories(categoriesQuery.data ?? [], settings.category_order),
    [categoriesQuery.data, settings.category_order],
  )

  const products = useMemo(
    () => joinCatalog(productsQuery.data ?? [], categories),
    [productsQuery.data, categories],
  )

  return {
    products,
    categories,
    isLoaded: !productsQuery.isLoading && !categoriesQuery.isLoading,
    categoryOrderReady:
      categoriesQuery.isSuccess &&
      categoriesQuery.fetchStatus === 'idle' &&
      settingsQuery.isSuccess &&
      settingsQuery.fetchStatus === 'idle',
    error: productsQuery.error ?? categoriesQuery.error ?? settingsQuery.error,
    refetch: () => {
      void productsQuery.refetch()
      void categoriesQuery.refetch()
      void settingsQuery.refetch()
    },
  }
}

/** Loads technical_description on demand when the slim catalog row omitted it. */
export function useProductTechnicalDescription(
  product: Pick<Product, 'model' | 'technical_description'> | undefined,
) {
  const backend = useBackend()
  const needsDetail = Boolean(
    product && product.technical_description === undefined && backend.catalog.loadProductDetail,
  )
  const query = useQuery({
    ...productDetailQueryOptions(backend, product?.model ?? ''),
    enabled: needsDetail,
  })
  return {
    technicalDescription: product?.technical_description ?? query.data?.technical_description ?? '',
    needsDetail,
    isPending: needsDetail && query.isPending,
    isLoaded: needsDetail && query.isSuccess,
  }
}

/** Categories in the admin-defined order, without reading the product rows. */
export function useCategories(): Categories {
  const backend = useBackend()
  const settingsQuery = useSiteSettings()
  const categoriesQuery = useQuery(categoriesQueryOptions(backend))
  const categories = useMemo(
    () => orderCategories(categoriesQuery.data ?? [], settingsQuery.settings.category_order),
    [categoriesQuery.data, settingsQuery.settings.category_order],
  )
  return {
    categories,
    isLoaded: !categoriesQuery.isLoading,
    error: categoriesQuery.error ?? settingsQuery.error,
    refetch: () => {
      void categoriesQuery.refetch()
      void settingsQuery.refetch()
    },
  }
}

/**
 * The same catalog, but suspends until the route loader (or the first fetch)
 * fills the cache. Public route pages use this so the first view never renders
 * an empty catalog while the loader already had the data.
 */
export function useCatalogSuspense(): Catalog {
  const backend = useBackend()
  const [productsQuery, categoriesQuery, settingsQuery] = useSuspenseQueries({
    queries: [
      productsQueryOptions(backend),
      categoriesQueryOptions(backend),
      siteSettingsQueryOptions(backend),
    ],
  })

  const { products, categories } = useMemo(
    () =>
      joinedCatalog(
        productsQuery.data,
        orderCategories(categoriesQuery.data, settingsQuery.data.category_order),
      ),
    [productsQuery.data, categoriesQuery.data, settingsQuery.data.category_order],
  )

  return {
    products,
    categories,
    isLoaded: true,
    categoryOrderReady:
      categoriesQuery.fetchStatus === 'idle' && settingsQuery.fetchStatus === 'idle',
    error: productsQuery.error ?? categoriesQuery.error ?? settingsQuery.error ?? null,
    refetch: () => {
      void productsQuery.refetch()
      void categoriesQuery.refetch()
      void settingsQuery.refetch()
    },
  }
}
