import { createRouter } from '@tanstack/react-router'
import { PageLoader, appContext } from './App'
import { parseSearch, stringifySearch } from './lib/router-search'
import { routeTree } from './routeTree.gen'

export const router = createRouter({
  routeTree,
  context: appContext,
  parseSearch,
  stringifySearch,
  defaultPendingComponent: PageLoader,
  // Preload the page chunk and its first-view data when a link shows intent;
  // 50 ms keeps a pointer sweeping across the page from starting reads.
  defaultPreload: 'intent',
  defaultPreloadDelay: 50,
  // A preloaded match is always revalidated in the loader, but the query cache
  // (5 min staleTime) means the loader usually returns without a network read.
  defaultPreloadStaleTime: 0,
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
