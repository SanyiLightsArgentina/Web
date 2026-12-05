import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import Products, { ProductsLoadError } from '@/pages/Products'
import { queryKeys } from '@/lib/queries'
import {
  categoriesQueryOptions,
  productsQueryOptions,
  siteSettingsQueryOptions,
} from '@/lib/query-options'

/** The catalog as the URL spells it; the page decides what bad values mean. */
export interface CatalogSearch {
  q?: string
  categoria?: string
  nuevos?: string
  pagina?: string
  [key: string]: string | undefined
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

function ProductsRouteError() {
  const router = useRouter()
  const queryClient = useQueryClient()
  return (
    <ProductsLoadError
      onRetry={() => {
        void queryClient.resetQueries({ queryKey: queryKeys.products })
        void queryClient.resetQueries({ queryKey: queryKeys.categories })
        void queryClient.resetQueries({ queryKey: queryKeys.siteSettings })
        void router.invalidate()
      }}
    />
  )
}

export const Route = createFileRoute('/productos')({
  // Old links with unknown or bad params still open the catalog.
  validateSearch: (search: Record<string, string>): CatalogSearch => ({
    q: text(search.q),
    categoria: text(search.categoria),
    nuevos: text(search.nuevos),
    pagina: text(search.pagina),
  }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(productsQueryOptions(context.backend)),
      context.queryClient.ensureQueryData(categoriesQueryOptions(context.backend)),
      context.queryClient.ensureQueryData(siteSettingsQueryOptions(context.backend)),
    ]),
  component: Products,
  errorComponent: ProductsRouteError,
})
