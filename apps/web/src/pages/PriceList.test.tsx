import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import { QuoteListProvider } from '@/hooks/use-quote-list'
import { testBackend } from '@/test/backend'
import { createTestRouter, loadTestRouter } from '@/test/router'
import { parseSiteSettings } from '@sanyi/core/site-settings'
import type { PriceList } from '@sanyi/core/price-list'
import { priceListByTokenQueryOptions } from '@/lib/query-options'
import PriceListRoute from './PriceList'

const list: PriceList = {
  updated_on: '2026-12-01',
  sectors: ['Láser', 'Iluminación'],
  items: [
    {
      id: 1,
      sector: 'Iluminación',
      family: 'Beam',
      name: 'Beam 380',
      model: 'SPL-380',
      price: 1500,
      price_per: 'unit',
      pack_type: 'Caja',
      pack_qty: 2,
      pack_area: null,
      is_new: true,
      image: '',
    },
    {
      id: 2,
      sector: 'Láser',
      family: 'Láser',
      name: 'Láser RGB 10W',
      model: 'SPL-RGB-110',
      price: null,
      price_per: '',
      pack_type: '',
      pack_qty: null,
      pack_area: null,
      is_new: false,
      image: '',
    },
  ],
}

async function renderAt(
  token: string,
  loadByToken = vi.fn(async (value: string) => (value === 'ok' ? list : null)),
  { prefetch = false }: { prefetch?: boolean } = {},
) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const track = vi.fn(async () => {})
  const backend = testBackend({
    priceList: { loadByToken },
    metrics: { track, load: vi.fn() },
    catalog: {
      loadProducts: async () => [
        { id: 9, model: 'SPL-380', description: '', category_id: 1, new: false },
      ],
      loadCategories: async () => [],
      loadSiteSettings: async () => parseSiteSettings(null),
    },
  })
  // What the route loader does before the page renders.
  if (prefetch) {
    await queryClient.ensureQueryData(priceListByTokenQueryOptions(backend, token))
  }
  const router = createTestRouter(`/lista/${token}`, [
    {
      path: '/lista/$token',
      element: (
        <QuoteListProvider>
          <PriceListRoute />
        </QuoteListProvider>
      ),
    },
  ])
  await loadTestRouter(router)
  render(
    <BackendProvider backend={backend}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </BackendProvider>,
  )
  return { track, loadByToken, queryClient }
}

it('blocks unknown or revoked Price-list links without revealing prices or offering a retry', async () => {
  await renderAt('nope')
  expect(
    await screen.findByRole('heading', { name: 'Este enlace no está disponible' }),
  ).toBeInTheDocument()
  expect(screen.queryByText(/US\$/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument()
})

it('counts only a single visit when opening a Price-list link', async () => {
  const { loadByToken } = await renderAt('ok', undefined, { prefetch: true })
  expect(await screen.findByText(/actualizado al 01\/12\/2026/)).toBeInTheDocument()
  expect(loadByToken).toHaveBeenCalledTimes(1)
})

it('displays Price list sectors in saved order, shows prices, and attributes opened items to the link', async () => {
  const user = userEvent.setup()
  const { track } = await renderAt('ok')
  expect(await screen.findByText(/actualizado al 01\/12\/2026/)).toBeInTheDocument()
  const tiles = screen.getAllByRole('button', { name: /modelo/ })
  expect(tiles.map((tile) => within(tile).getByText(/Láser|Iluminación/).textContent)).toEqual([
    'Láser',
    'Iluminación',
  ])

  expect(screen.getByRole('link', { name: /Fichas técnicas y videos/ })).toHaveAttribute(
    'href',
    '/productos',
  )
  expect(document.querySelector('header img')).toHaveAttribute('fetchpriority', 'high')
  await user.click(screen.getByRole('button', { name: /Iluminación/ }))
  const card = await screen.findByRole('button', { name: /Beam 380/ })
  expect(card).toHaveTextContent('Ficha y videos')
  await user.click(card)
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('Caja · 2 u.')).toBeInTheDocument()
  expect(within(dialog).getByRole('link', { name: /Ver ficha/ })).toHaveAttribute(
    'href',
    '/producto/SPL-380',
  )
  expect(track).toHaveBeenCalledWith({ kind: 'price_item_view', itemId: 1, source: 'price_list' })
})

it('searches across all Price list sectors and displays "Consultar" for unpriced items', async () => {
  const user = userEvent.setup()
  await renderAt('ok')
  await user.type(await screen.findByRole('searchbox', { name: /Buscar equipo/ }), 'laser')
  expect(screen.getByRole('heading', { name: /Resultados para/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Láser RGB 10W/ })).toHaveTextContent('Consultar')
})

it('paginates large Price list result sets and loads more on demand', async () => {
  const user = userEvent.setup()
  const largeList: PriceList = {
    updated_on: '2026-12-01',
    sectors: ['Iluminación'],
    items: Array.from({ length: 75 }, (_, index) => ({
      id: index + 1,
      sector: 'Iluminación',
      family: 'Beam',
      name: `Beam ${index + 1}`,
      model: `SPL-${index + 1}`,
      price: 1000 + index,
      price_per: 'unit',
      pack_type: 'Caja',
      pack_qty: 2,
      pack_area: null,
      is_new: false,
      image: '',
    })),
  }
  await renderAt(
    'large',
    vi.fn(async () => largeList),
  )
  await user.type(await screen.findByRole('searchbox', { name: /Buscar equipo/ }), 'beam')
  expect(screen.getByRole('button', { name: /Beam 60/ })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Beam 61/ })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: /Ver más \(15\)/ }))
  expect(screen.getByRole('button', { name: /Beam 75/ })).toBeInTheDocument()
})
