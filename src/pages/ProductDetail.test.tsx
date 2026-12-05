import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { RouterProvider } from '@tanstack/react-router'
import { expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import { QuoteListProvider } from '@/hooks/use-quote-list'
import { defaultSettings } from '@/lib/site-settings'
import { testBackend } from '@/test/backend'
import { createTestRouter, loadTestRouter } from '@/test/router'
import ProductDetail from './ProductDetail'

it('renders not-found rather than loading for a loaded empty catalog', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const backend = testBackend({
    catalog: {
      loadProducts: async () => [],
      loadCategories: async () => [],
      loadSiteSettings: async () => defaultSettings,
    },
  })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createTestRouter('/producto/missing', [
    {
      path: '/producto/$model',
      element: (
        <QuoteListProvider>
          <ProductDetail />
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
  await waitFor(() => expect(screen.getByText('Producto no encontrado')).toBeInTheDocument())
  expect(screen.queryByText('Cargando producto...')).not.toBeInTheDocument()
})
