import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'bun:test'
import type { Mock } from 'bun:test'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { BackendProvider } from '@/hooks/use-backend'
import { QuoteListProvider } from '@/hooks/use-quote-list'
import type { CatalogProduct } from '@/lib/catalog'
import { defaultSettings } from '@/lib/site-settings'
import { testBackend } from '@/test/backend'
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
  const navigate = useNavigate()
  return (
    <>
      <output data-testid="location">{location.pathname + location.search}</output>
      <button type="button" onClick={() => navigate(-1)}>
        Browser Back
      </button>
    </>
  )
}

function renderJourney(entry: string, loadProductsImpl?: () => Promise<Array<CatalogProduct>>) {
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
  render(
    <BackendProvider backend={backend}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[entry]}>
          <QuoteListProvider>
            <LocationProbe />
            <Routes>
              <Route path="/productos" element={<Products />} />
              <Route path="/producto/:model" element={<ProductDetail />} />
            </Routes>
          </QuoteListProvider>
        </MemoryRouter>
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

describe('catalog → Product → catalog', () => {
  it('preserves filters, page and position through search and related Products', async () => {
    const user = userEvent.setup()
    const origin = '/productos?categoria=Lights&q=Lamp&nuevos=1&pagina=2'
    renderJourney(origin)
    await screen.findByRole('heading', { name: 'Lamp 20' })
    Object.defineProperty(window, 'scrollY', { value: 640 })
    fireEvent.scroll(window)
    await user.click(screen.getByRole('button', { name: 'Buscar productos' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByRole('textbox', { name: 'Buscar productos' }), 'Lamp 00')
    await user.click(within(dialog).getByRole('button', { name: 'Ver Detalles' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Lamp 00' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver a Productos' })).toHaveAttribute('href', origin)
    await user.click(closestLink(screen.getByRole('heading', { name: 'Lamp 01' })))
    expect(screen.getByRole('heading', { level: 1, name: 'Lamp 01' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Volver a Productos' }))
    expect(screen.getByTestId('location')).toHaveTextContent(origin)
    await waitFor(() =>
      expect(scrollToSpy).toHaveBeenLastCalledWith({ top: 640, behavior: 'instant' }),
    )
    expect(screen.getByRole('heading', { name: 'Lamp 20' })).toBeInTheDocument()
  })

  it('preserves ordinary card navigation and browser Back', async () => {
    const user = userEvent.setup()
    const origin = '/productos?categoria=Lights&pagina=2'
    renderJourney(origin)
    const lamp20 = await screen.findByRole('heading', { name: 'Lamp 20' })
    await user.click(closestLink(lamp20))
    expect(screen.getByRole('link', { name: 'Volver a Productos' })).toHaveAttribute('href', origin)
    await user.click(screen.getByRole('button', { name: 'Browser Back' }))
    expect(screen.getByTestId('location')).toHaveTextContent(origin)
    expect(screen.getByRole('heading', { name: 'Lamp 20' })).toBeInTheDocument()
  })

  it('falls back to the unfiltered catalog on direct Product entry', async () => {
    renderJourney('/producto/Lamp%2000')
    expect(await screen.findByRole('link', { name: 'Volver a Productos' })).toHaveAttribute(
      'href',
      '/productos',
    )
  })

  it('retains return context when a Product is no longer available', async () => {
    const user = userEvent.setup()
    const origin = '/productos?categoria=Lights&pagina=2'
    const { setProducts } = renderJourney(origin)
    const lamp20 = await screen.findByRole('heading', { name: 'Lamp 20' })
    await user.click(closestLink(lamp20))
    await setProducts([])
    expect(
      await screen.findByRole('heading', { name: 'Producto no encontrado' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Volver a Productos' }))
    expect(screen.getByTestId('location')).toHaveTextContent(origin)
  })

  it('restores position only after the returned catalog has loaded', async () => {
    const user = userEvent.setup()
    const origin = '/productos?q=Lamp&pagina=2'
    const allProducts = makeProducts()
    let resolveReload!: (next: Array<CatalogProduct>) => void
    let deferReload = false
    const { queryClient } = renderJourney(origin, () =>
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
    await user.click(screen.getByRole('link', { name: 'Volver a Productos' }))
    expect(scrollToSpy).not.toHaveBeenCalled()
    await act(async () => {
      resolveReload(allProducts)
    })
    await waitFor(() =>
      expect(scrollToSpy).toHaveBeenLastCalledWith({ top: 920, behavior: 'instant' }),
    )
  })

  it('resets pagination when changing filters', async () => {
    renderJourney('/productos?q=Lamp&pagina=2')
    await screen.findByRole('heading', { name: 'Lamp 20' })
    fireEvent.change(screen.getByPlaceholderText('Buscar productos...'), {
      target: { value: 'Lamp 01' },
    })
    expect(screen.getByTestId('location')).toHaveTextContent('/productos?q=Lamp+01')
    expect(screen.getByTestId('location')).not.toHaveTextContent('pagina=')
  })
})
