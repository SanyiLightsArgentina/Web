import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import ProductDetail, { ProductLoadError } from '@/pages/ProductDetail'
import { queryKeys } from '@/lib/queries'
import {
  categoriesQueryOptions,
  productsQueryOptions,
  siteSettingsQueryOptions,
} from '@/lib/query-options'

function ProductRouteError() {
  const router = useRouter()
  const queryClient = useQueryClient()
  return (
    <ProductLoadError
      onRetry={() => {
        void queryClient.resetQueries({ queryKey: queryKeys.products })
        void queryClient.resetQueries({ queryKey: queryKeys.categories })
        void queryClient.resetQueries({ queryKey: queryKeys.siteSettings })
        void router.invalidate()
      }}
    />
  )
}

export const Route = createFileRoute('/producto/$model')({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(productsQueryOptions(context.backend)),
      context.queryClient.ensureQueryData(categoriesQueryOptions(context.backend)),
      context.queryClient.ensureQueryData(siteSettingsQueryOptions(context.backend)),
    ]),
  component: ProductDetail,
  errorComponent: ProductRouteError,
})
