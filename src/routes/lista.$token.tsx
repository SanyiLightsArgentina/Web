import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import PriceListRoute, { PriceListLoadError } from '@/pages/PriceList'
import {
  categoriesQueryOptions,
  priceListByTokenQueryOptions,
  productsQueryOptions,
  siteSettingsQueryOptions,
} from '@/lib/query-options'

export interface PriceListSearch {
  sector?: string
  familia?: string
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

function PriceListRouteError() {
  const router = useRouter()
  const queryClient = useQueryClient()
  return (
    <PriceListLoadError
      onRetry={() => {
        void queryClient.resetQueries({ queryKey: ['price-list'] })
        void router.invalidate()
      }}
    />
  )
}

export const Route = createFileRoute('/lista/$token')({
  validateSearch: (search: Record<string, string>): PriceListSearch => ({
    sector: text(search.sector),
    familia: text(search.familia),
  }),
  // No loaderDeps: moving between sectors is a client-side change on the same
  // private link, and must not reload (or count) the price list again.
  loader: async ({ context, params, preload, location }) => {
    // Preloading a private link would record a view before the visitor opens it.
    if (preload) {
      return
    }
    const { queryClient, backend } = context
    const search = location.search as PriceListSearch
    // The list itself is what the first view waits for. The header menu and the
    // WhatsApp button have defaults, and the catalog only adds "Ficha y videos"
    // badges, so they warm in parallel instead of delaying the link.
    void queryClient.ensureQueryData(siteSettingsQueryOptions(backend)).catch(() => undefined)
    void queryClient.ensureQueryData(categoriesQueryOptions(backend)).catch(() => undefined)
    if (search.sector || search.familia) {
      void queryClient.ensureQueryData(productsQueryOptions(backend)).catch(() => undefined)
    }
    await queryClient.ensureQueryData({
      ...priceListByTokenQueryOptions(backend, params.token),
      // gcTime 0 drops the list as soon as the loader leaves it without an
      // observer. Keep it until the page mounts, or the page fetches it again.
      gcTime: 60_000,
    })
  },
  component: PriceListRoute,
  errorComponent: PriceListRouteError,
})
