import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { RouterProvider } from '@tanstack/react-router'
import { expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import { GENERAL_WHATSAPP_MESSAGE, whatsappUrl } from '@/lib/contact'
import { defaultSettings } from '@/lib/site-settings'
import { testBackend } from '@/test/backend'
import { createTestRouter, loadTestRouter } from '@/test/router'
import NotFound from './NotFound'

it('opens WhatsApp through the backend seam and tracks the click on the 404 page', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const popup: any = { opener: window, location: { href: '' }, close: vi.fn() }
  vi.spyOn(window, 'open').mockReturnValue(popup)

  const track = vi.fn(async () => {})
  const backend = testBackend({
    catalog: {
      loadProducts: async () => [],
      loadCategories: async () => [],
      loadSiteSettings: async () => ({
        ...defaultSettings,
        contact: { ...defaultSettings.contact, phone: '5491199990000' },
      }),
    },
    metrics: {
      track,
      load: async () => {
        throw new Error('unused')
      },
    },
  })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  const router = createTestRouter('/missing', [{ path: '/missing', element: <NotFound /> }])
  await loadTestRouter(router)
  render(
    <BackendProvider backend={backend}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </BackendProvider>,
  )

  fireEvent.click(screen.getByRole('button', { name: 'Contactar por WhatsApp' }))

  await waitFor(() => {
    expect(popup.location.href).toBe(whatsappUrl('5491199990000', GENERAL_WHATSAPP_MESSAGE))
  })
  expect(popup.opener).toBeNull()
  expect(track).toHaveBeenCalledWith({ kind: 'whatsapp_click' })
})
