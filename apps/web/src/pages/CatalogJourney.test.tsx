import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, useLocation, useRouter } from '@tanstack/react-router'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'bun:test'
import type { Mock } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import { QuoteListProvider } from '@/hooks/use-quote-list'
import { defaultSettings } from '@sanyi/core/site-settings'
import type { CatalogProduct } from '@/lib/catalog'
import { testBackend } from '@/test/backend'
import { createTestRouter, loadTestRouter } from '@/test/router'
import ProductDetail from './ProductDetail'
import Products from './Products'

function makeProducts(): Array<CatalogProduct> {
  return Array.from({ length: 25 }, (_, index) => ({
    id: index + 1,
    model: `Lamp ${String(index).padStart(2, '0')}`,
    description: 'LED lighting',
    category_id: 1,
    category_name: 'Lights',
    new: true,
    images: [],
    contents: [],
    videos: [],
  }))
}

function closestLink(element: Element): HTMLAnchorElement {
  const link = element.closest('a')
  if (!link) {
    throw new Error('Expected the product card to be a link')
  }
  return link
}

function LocationProbe() {
  const location = useLocation()
  const router = useRouter()
  return (
    <>
      <output data-testid="location">{location.pathname + location.searchStr}</output>
      <button type="button" onClick={() => router.history.back()}>
        Browser Back
      </button>
    </>
  )
}

async function renderJourney(
  entry: string,
  loadProductsImpl?: () => Promise<Array<CatalogProduct>>,
) {
  let products = makeProducts()
  const loadProducts = loadProductsImpl ?? (async () => products)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const backend = testBackend({
    catalog: {
      loadProducts,
      loadCategories: async () => [{ id: 1, name: 'Lights' }],
      loadSiteSettings: async () => defaultSettings,
    },
  })
  const router = createTestRouter(
    entry,
    [
      { path: '/productos', element: <Products /> },
      { path: '/producto/$model', element: <ProductDetail /> },
    ],
    (children) => (
      <QuoteListProvider>
        <LocationProbe />
        {children}
      </QuoteListProvider>
    ),
  )
  await loadTestRouter(router)
  render(
    <BackendProvider backend={backend}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </BackendProvider>,
  )
  return {
    queryClient,
    setProducts: async (next: Array<CatalogProduct>) => {
      products = next
      await act(async () => {
        await queryClient.invalidateQueries({ queryKey: ['products'] })
      })
    },
  }
}

let scrollToSpy: Mock<typeof window.scrollTo>

beforeEach(() => {
  Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 0 })
  scrollToSpy = vi
    .spyOn(window, 'scrollTo')
    .mockImplementation((options?: ScrollToOptions | number, y?: number) => {
      Object.defineProperty(window, 'scrollY', {
        configurable: true,
        writable: true,
        value: typeof options === 'number' ? (y ?? 0) : (options?.top ?? 0),
      })
    })
})
afterEach(() => vi.restoreAllMocks())

describe('Browsing from catalog to Product and back', () => {
  it('preserves catalog filters, page, and scroll position across search and related Products', async () => {
    const user = userEvent.setup()
    const origin = '/productos?categoria=Lights&q=Lamp&nuevos=1&pagina=2'
    await renderJourney(origin)
    await screen.findByRole('heading', { name: 'Lamp 20' })
    Object.defineProperty(window, 'scrollY', { value: 640 })
    fireEvent.scroll(window)
    await user.click(screen.getByRole('button', { name: 'Buscar productos' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByRole('textbox', { name: 'Buscar productos' }), 'Lamp 00')
    await user.click(within(dialog).getByRole('button', { name: 'Ver Detalles' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Lamp 00' })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'Volver a Productos' })).toHaveAttribute(
      'href',
      origin,
    )
    await user.click(closestLink(await screen.findByRole('heading', { name: 'Lamp 01' })))
    expect(await screen.findByRole('heading', { level: 1, name: 'Lamp 01' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Volver a Productos' }))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(origin))
    await waitFor(() =>
      expect(scrollToSpy).toHaveBeenLastCalledWith({ top: 640, behavior: 'instant' }),
    )
    expect(screen.getByRole('heading', { name: 'Lamp 20' })).toBeInTheDocument()
  })

  it('loads only the first catalog Product image with high priority', async () => {
    await renderJourney('/productos')
    const first = await screen.findByRole('heading', { name: 'Lamp 00' })
    const second = screen.getByRole('heading', { name: 'Lamp 01' })
    expect(within(closestLink(first)).getByRole('img')).toHaveAttribute('fetchpriority', 'high')
    expect(within(closestLink(second)).getByRole('img')).not.toHaveAttribute('fetchpriority')
  })

  it('restores filtered catalog state when returning from a Product via Back', async () => {
    const user = userEvent.setup()
    const origin = '/productos?categoria=Lights&pagina=2'
    await renderJourney(origin)
    const lamp20 = await screen.findByRole('heading', { name: 'Lamp 20' })
    await user.click(closestLink(lamp20))
    expect(await screen.findByRole('link', { name: 'Volver a Productos' })).toHaveAttribute(
      'href',
      origin,
    )
    await user.click(screen.getByRole('button', { name: 'Browser Back' }))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(origin))
    expect(await screen.findByRole('heading', { name: 'Lamp 20' })).toBeInTheDocument()
  })

  it('returns to the unfiltered catalog when a visitor lands directly on a Product page', async () => {
    await renderJourney('/producto/Lamp%2000')
    expect(await screen.findByRole('link', { name: 'Volver a Productos' })).toHaveAttribute(
      'href',
      '/productos',
    )
  })

  it('preserves the catalog return link when a requested Product is no longer available', async () => {
    const user = userEvent.setup()
    const origin = '/productos?categoria=Lights&pagina=2'
    const { setProducts } = await renderJourney(origin)
    const lamp20 = await screen.findByRole('heading', { name: 'Lamp 20' })
    await user.click(closestLink(lamp20))
    await setProducts([])
    expect(
      await screen.findByRole('heading', { name: 'Producto no encontrado' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Volver a Productos' }))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(origin))
  })

  it('waits for catalog Products to finish loading before restoring scroll position', async () => {
    const user = userEvent.setup()
    const origin = '/productos?q=Lamp&pagina=2'
    const allProducts = makeProducts()
    let resolveReload!: (next: Array<CatalogProduct>) => void
    let deferReload = false
    const { queryClient } = await renderJourney(origin, () =>
      deferReload
        ? new Promise<Array<CatalogProduct>>((resolve) => {
            resolveReload = resolve
          })
        : Promise.resolve(allProducts),
    )
    const lamp20 = await screen.findByRole('heading', { name: 'Lamp 20' })
    Object.defineProperty(window, 'scrollY', { value: 920 })
    fireEvent.scroll(window)
    await user.click(closestLink(lamp20))
    deferReload = true
    await act(async () => {
      queryClient.removeQueries({ queryKey: ['products'] })
    })
    scrollToSpy.mockClear()
    await user.click(await screen.findByRole('link', { name: 'Volver a Productos' }))
    expect(scrollToSpy).not.toHaveBeenCalled()
    await act(async () => {
      resolveReload(allProducts)
    })
    await waitFor(() =>
      expect(scrollToSpy).toHaveBeenLastCalledWith({ top: 920, behavior: 'instant' }),
    )
  })

  it('resets to page 1 when changing catalog filters', async () => {
    await renderJourney('/productos?q=Lamp&pagina=2')
    await screen.findByRole('heading', { name: 'Lamp 20' })
    fireEvent.change(screen.getByPlaceholderText('Buscar productos...'), {
      target: { value: 'Lamp 01' },
    })
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/productos?q=Lamp+01'),
    )
    expect(screen.getByTestId('location')).not.toHaveTextContent('pagina=')
  })
})
