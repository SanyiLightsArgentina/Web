import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { describe, expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import { defaultSettings } from '@/lib/site-settings'
import { testBackend } from '@/test/backend'
import { NavigationLinks } from './navigation-links'

function Location() {
  const location = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <output>{location.pathname + location.search}</output>
      <button type="button" onClick={() => navigate(-1)}>
        Back
      </button>
    </>
  )
}
describe('category navigation', () => {
  it.each(['desktop', 'mobile'] as const)(
    'uses shareable category links in %s layout',
    async (layout) => {
      const onNavigate = vi.fn()
      const backend = testBackend({
        catalog: {
          loadProducts: async () => [],
          loadCategories: async () => [
            { id: 1, name: 'Wash & LED' },
            { id: 2, name: 'Todos' },
          ],
          loadSiteSettings: async () => defaultSettings,
        },
      })
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      render(
        <BackendProvider backend={backend}>
          <QueryClientProvider client={queryClient}>
            <MemoryRouter>
              <NavigationLinks layout={layout} onContact={vi.fn()} onNavigate={onNavigate} />
              <Location />
            </MemoryRouter>
          </QueryClientProvider>
        </BackendProvider>,
      )
      const link = await waitFor(() => screen.getByRole('link', { name: 'Wash & LED' }))
      fireEvent.click(link)
      expect(screen.getByRole('status').textContent).toBe('/productos?categoria=Wash+%26+LED')
      expect(onNavigate).toHaveBeenCalledOnce()
      fireEvent.click(screen.getByText('Back'))
      expect(screen.getByRole('status').textContent).toBe('/')
    },
  )
})
