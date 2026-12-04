import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import { QuoteListProvider } from '@/hooks/use-quote-list'
import { defaultSettings } from '@/lib/site-settings'
import { testBackend } from '@/test/backend'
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
  render(
    <BackendProvider backend={backend}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/producto/missing']}>
          <QuoteListProvider>
            <Routes>
              <Route path="/producto/:model" element={<ProductDetail />} />
            </Routes>
          </QuoteListProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </BackendProvider>,
  )
  await waitFor(() => expect(screen.getByText('Producto no encontrado')).toBeInTheDocument())
  expect(screen.queryByText('Cargando producto...')).not.toBeInTheDocument()
})
