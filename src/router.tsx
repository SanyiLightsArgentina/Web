import { createRouter } from '@tanstack/react-router'
import { PageLoader } from './App'
import { parseSearch, stringifySearch } from './lib/router-search'
import { routeTree } from './routeTree.gen'

export const router = createRouter({
  routeTree,
  parseSearch,
  stringifySearch,
  defaultPendingComponent: PageLoader,
  // The old Suspense fallback appeared at once and vanished as soon as the
  // chunk arrived; no artificial minimum keeps a spinner on a fast hop.
  defaultPendingMs: 0,
  defaultPendingMinMs: 0,
  // Pages own their scroll: the catalog restores its position after it loads.
  scrollRestoration: () => false,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
