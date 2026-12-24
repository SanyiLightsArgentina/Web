import { render, fireEvent, screen } from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { expect, it, vi } from 'bun:test'
import { Link } from '@/components/ui/app-link'
import { parseSearch, stringifySearch } from '@/lib/router-search'

const settle = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })

async function renderIntentLink({ preload, target }: { preload?: false; target?: string } = {}) {
  const loader = vi.fn(async () => 'loaded')
  const rootRoute = createRootRoute({
    component: () => (
      <Link to="/next" preload={preload} target={target}>
        Siguiente
      </Link>
    ),
  })
  const nextRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/next',
    loader,
    component: () => <div>Siguiente</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([nextRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
    parseSearch,
    stringifySearch,
    defaultPreload: 'intent',
    defaultPreloadDelay: 50,
    defaultPreloadStaleTime: 0,
  })
  await router.load()
  render(<RouterProvider router={router} />)
  return { loader, link: await screen.findByRole('link', { name: 'Siguiente' }) }
}

it('does not preload links that open in a new tab', async () => {
  const { loader, link } = await renderIntentLink({ target: '_blank' })
  fireEvent.mouseEnter(link)
  fireEvent.focus(link)
  fireEvent.touchStart(link)
  await settle(80)
  expect(loader).not.toHaveBeenCalled()
})
