import { act, render } from '@testing-library/react'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import type { AnyRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { parseSearch, stringifySearch } from '@/lib/router-search'

export interface TestRoute {
  path: string
  element?: ReactNode
}

/** A real router with memory history, using the app's query-string spelling. */
export function createTestRouter(
  entry: string,
  routes: Array<TestRoute> = [],
  layout?: (children: ReactNode) => ReactNode,
) {
  const rootRoute = createRootRoute({
    component: () => {
      const outlet = <Outlet />
      return layout ? layout(outlet) : outlet
    },
  })
  const children = routes.map(({ path, element }) =>
    createRoute({ getParentRoute: () => rootRoute, path, component: () => element }),
  ) as Array<AnyRoute>
  return createRouter({
    routeTree: rootRoute.addChildren(children),
    history: createMemoryHistory({ initialEntries: [entry] }),
    parseSearch,
    stringifySearch,
    // Production has PageLoader; tests need a committed fallback for suspended
    // route data, just like the real router.
    defaultPendingComponent: () => <div aria-hidden>loading</div>,
  })
}

export async function loadTestRouter(router: ReturnType<typeof createTestRouter>) {
  await act(async () => {
    await router.load()
  })
}

export async function renderRoutes(
  entry: string,
  routes: Array<TestRoute> = [],
  layout?: (children: ReactNode) => ReactNode,
) {
  const router = createTestRouter(entry, routes, layout)
  await loadTestRouter(router)
  return render(<RouterProvider router={router} />)
}
