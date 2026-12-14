import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import Products, { ProductsLoadError } from '@/pages/Products'
import { ensureCatalog, resetCatalog } from '@/lib/query-options'
import { searchText } from '@/lib/router-search'

/** The catalog as the URL spells it; the page decides what bad values mean. */
export interface CatalogSearch {
  q?: string
  categoria?: string
  nuevos?: string
  pagina?: string
  [key: string]: string | undefined
}

function ProductsRouteError() {
  const router = useRouter()
  const queryClient = useQueryClient()
  return (
    <ProductsLoadError
      onRetry={() => {
        void resetCatalog(queryClient)
        void router.invalidate()
      }}
    />
  )
}

export const Route = createFileRoute('/productos')({
  // Old links with unknown or bad params still open the catalog.
  validateSearch: (search: Record<string, string>): CatalogSearch => ({
    q: searchText(search.q),
    categoria: searchText(search.categoria),
    nuevos: searchText(search.nuevos),
    pagina: searchText(search.pagina),
  }),
  // Filtering and pagination stay on /productos; only re-run ensureCatalog on route entry.
  shouldReload: ({ cause }) => cause !== 'stay',
  loader: ({ context }) => ensureCatalog(context.queryClient, context.backend),
  component: Products,
  errorComponent: ProductsRouteError,
})
