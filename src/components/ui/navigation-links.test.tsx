import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { useLocation, useRouter } from '@tanstack/react-router'
import { describe, expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import { defaultSettings } from '@/lib/site-settings'
import { testBackend } from '@/test/backend'
import { renderRoutes } from '@/test/router'
import { NavigationLinks } from './navigation-links'

function Location() {
  const location = useLocation()
  const router = useRouter()
  return (
    <>
      <output>{location.pathname + location.searchStr}</output>
      <button type="button" onClick={() => router.history.back()}>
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
      await renderRoutes(
        '/',
        [
          {
            path: '/',
            element: (
              <BackendProvider backend={backend}>
                <QueryClientProvider client={queryClient}>
                  <NavigationLinks layout={layout} onContact={vi.fn()} onNavigate={onNavigate} />
                </QueryClientProvider>
              </BackendProvider>
            ),
          },
          { path: '/productos' },
        ],
        (children) => (
          <>
            <Location />
            {children}
          </>
        ),
      )
      const link = await waitFor(() => screen.getByRole('link', { name: 'Wash & LED' }))
      fireEvent.click(link)
      await waitFor(() =>
        expect(screen.getByRole('status').textContent).toBe('/productos?categoria=Wash+%26+LED'),
      )
      expect(onNavigate).toHaveBeenCalledOnce()
      fireEvent.click(screen.getByText('Back'))
      await waitFor(() => expect(screen.getByRole('status').textContent).toBe('/'))
    },
  )
})
