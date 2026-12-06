import { createFileRoute } from '@tanstack/react-router'
import Index from '@/pages/Index'
import { ensureCatalog } from '@/lib/query-options'

export const Route = createFileRoute('/')({
  // The hero renders from its defaults immediately, so the warm-up must not
  // block it: cold entry stays as fast as before and each section keeps its
  // own loading/error fallback.
  loader: ({ context }) => {
    void ensureCatalog(context.queryClient, context.backend).catch(() => undefined)
  },
  component: Index,
})
