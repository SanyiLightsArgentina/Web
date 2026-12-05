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
import { router } from './router'

const settle = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })

it('preloads on intent while keeping the existing pending behaviour', () => {
  expect(router.options.defaultPreload).toBe('intent')
  expect(router.options.defaultPreloadDelay).toBe(50)
  expect(router.options.defaultPreloadStaleTime).toBe(0)
  expect(router.options.defaultPendingMs).toBe(0)
  expect(router.options.defaultPendingMinMs).toBe(0)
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

it('warms the destination on hover after the configured delay', async () => {
  const { loader, link } = await renderIntentLink()
  fireEvent.mouseEnter(link)
  expect(loader).not.toHaveBeenCalled()
  await settle(80)
  expect(loader).toHaveBeenCalledOnce()
})

it('warms the destination on keyboard focus', async () => {
  const { loader, link } = await renderIntentLink()
  fireEvent.focus(link)
  await settle(80)
  expect(loader).toHaveBeenCalledOnce()
})

it('leaves low-value links alone', async () => {
  const { loader, link } = await renderIntentLink({ preload: false })
  fireEvent.mouseEnter(link)
  fireEvent.focus(link)
  fireEvent.touchStart(link)
  await settle(80)
  expect(loader).not.toHaveBeenCalled()
})

it('never warms a link that opens another tab', async () => {
  const { loader, link } = await renderIntentLink({ target: '_blank' })
  fireEvent.mouseEnter(link)
  fireEvent.focus(link)
  fireEvent.touchStart(link)
  await settle(80)
  expect(loader).not.toHaveBeenCalled()
})

it('warms the destination on touch start', async () => {
  const { loader, link } = await renderIntentLink()
  fireEvent.touchStart(link)
  await settle(20)
  expect(loader).toHaveBeenCalledOnce()
})
