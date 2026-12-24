import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import ProductDetail, { ProductLoadError } from '@/pages/ProductDetail'
import { ensureProduct, productDetailQueryOptions, resetCatalog } from '@/lib/query-options'

function ProductRouteError() {
  const router = useRouter()
  const queryClient = useQueryClient()
  return (
    <ProductLoadError
      onRetry={() => {
        void resetCatalog(queryClient)
        void router.invalidate()
      }}
    />
  )
}

export const Route = createFileRoute('/producto/$model')({
  loader: ({ context, params }) => {
    if (context.backend.catalog.loadProductDetail) {
      void context.queryClient
        .ensureQueryData(productDetailQueryOptions(context.backend, params.model))
        .catch(() => undefined)
    }
    return ensureProduct(context.queryClient, context.backend, params.model)
  },
  component: ProductDetail,
  errorComponent: ProductRouteError,
})
