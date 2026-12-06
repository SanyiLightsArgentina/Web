import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import Products, { ProductsLoadError } from '@/pages/Products'
import { ensureCatalog, resetCatalog } from '@/lib/query-options'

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
        void resetCatalog(queryClient)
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
  loader: ({ context }) => ensureCatalog(context.queryClient, context.backend),
  component: Products,
  errorComponent: ProductsRouteError,
})
