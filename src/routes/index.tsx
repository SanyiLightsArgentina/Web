import { createFileRoute } from '@tanstack/react-router'
import Index from '@/pages/Index'
import {
  categoriesQueryOptions,
  productsQueryOptions,
  siteSettingsQueryOptions,
} from '@/lib/query-options'

export const Route = createFileRoute('/')({
  // The hero renders from its defaults immediately, so the warm-up must not
  // block it: cold entry stays as fast as before and each section keeps its
  // own loading/error fallback.
  loader: ({ context }) => {
    const { queryClient, backend } = context
    void queryClient.ensureQueryData(siteSettingsQueryOptions(backend)).catch(() => undefined)
    void queryClient.ensureQueryData(productsQueryOptions(backend)).catch(() => undefined)
    void queryClient.ensureQueryData(categoriesQueryOptions(backend)).catch(() => undefined)
  },
  component: Index,
})
