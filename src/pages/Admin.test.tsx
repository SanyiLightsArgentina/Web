import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import type { AdminAuthStore, PanelUser } from '@/lib/auth'
import type { PriceListLink } from '@/lib/price-list'
import { isTrackingOptedOut, setTrackingOptOut } from '@/lib/site-metrics'
import { defaultSettings } from '@/lib/site-settings'
import { testBackend } from '@/test/backend'
import AdminRoute from './Admin'

function renderAdmin(auth: AdminAuthStore, parts: Parameters<typeof testBackend>[0] = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const backend = testBackend({
    auth,
    catalog: {
      loadProducts: async () => [],
      loadCategories: async () => [],
      loadSiteSettings: async () => defaultSettings,
    },
    ...parts,
  })
  return render(
    <BackendProvider backend={backend}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/admin']}>
          <AdminRoute />
        </MemoryRouter>
      </QueryClientProvider>
    </BackendProvider>,
  )
}

describe('AdminRoute', () => {
  it('renders the login form when signed out and opens the workspace after sign-in', async () => {
    setTrackingOptOut(false)
    const admin: PanelUser = { id: 'u1', username: 'sanyi', role: 'admin' }
    const authenticate = vi.fn(async () => admin)
    const auth: AdminAuthStore = {
      authenticate,
      getSession: async () => null,
      signOut: async () => {},
      observe: () => () => {},
    }

    renderAdmin(auth)

    const userInput = await screen.findByLabelText(/^usuario$/i)
    const passInput = screen.getByLabelText(/^contraseña$/i)
    fireEvent.change(userInput, { target: { value: 'sanyi' } })
    fireEvent.change(passInput, { target: { value: 'secret' } })
    fireEvent.click(screen.getByRole('button', { name: /ingresar|iniciar/i }))

    await waitFor(() => {
      expect(authenticate).toHaveBeenCalledWith('sanyi', 'secret')
    })
    await screen.findByRole('heading', { level: 1 })
    expect(isTrackingOptedOut()).toBe(true)
  })

  it('shows a seller only their links and what their clients saw', async () => {
    setTrackingOptOut(false)
    const seller: PanelUser = { id: 'u2', username: 'juan', role: 'seller' }
    const link: PriceListLink = {
      id: 'l1',
      token: 'tok',
      label: 'Iluminación Pérez',
      created_at: new Date().toISOString(),
      revoked_at: null,
      invalidated: false,
      expires_at: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      seller: 'juan',
    }
    const createLink = vi.fn(async (label: string, days: number | null) => ({
      ...link,
      id: 'l2',
      label,
      expires_at: days === null ? null : link.expires_at,
    }))
    renderAdmin(
      {
        authenticate: async () => seller,
        getSession: async () => seller,
        signOut: async () => {},
        observe: () => () => {},
      },
      {
        priceList: { loadLinks: async () => [link], createLink },
        metrics: {
          loadLinks: async () => [
            {
              link_id: 'l1',
              opens: 4,
              visitors: 2,
              item_views: 9,
              product_views: 3,
              whatsapp_clicks: 1,
              last_seen: new Date().toISOString(),
            },
          ],
        },
      },
    )

    expect(await screen.findByRole('heading', { level: 1, name: 'Mis links' })).toBeTruthy()
    expect(screen.queryByText('Productos')).toBeNull()
    expect(await screen.findByText(/Vence en 3 días · 4 visitas/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Nunca' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Borrar link/ })).toBeNull()

    fireEvent.change(screen.getByLabelText('Nombre del cliente'), {
      target: { value: 'Sonido Gómez' },
    })
    fireEvent.click(screen.getByRole('button', { name: '15 días' }))
    fireEvent.click(screen.getByRole('button', { name: /Crear/ }))
    await waitFor(() => expect(createLink).toHaveBeenCalledWith('Sonido Gómez', 15))
    await waitFor(() => expect(screen.getByLabelText('Nombre del cliente')).toHaveValue(''))
    expect(isTrackingOptedOut()).toBe(true)
  })
})
