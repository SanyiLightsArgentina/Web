import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, useLocation } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import type { PanelUser } from '@sanyi/core/auth'
import type { PriceListLink } from '@sanyi/core/price-list'
import type { AdminAuthStore } from '@/lib/auth'
import { testBackend } from '@/test/backend'
import { createTestRouter, loadTestRouter } from '@/test/router'
import SellersRoute from './Sellers'

function Location() {
  return <p data-testid="location">{useLocation().pathname}</p>
}

async function renderSellers(auth: AdminAuthStore, parts: Parameters<typeof testBackend>[0] = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const backend = testBackend({ auth, priceList: { loadLinks: async () => [] }, ...parts })
  const router = createTestRouter(
    '/vendedores',
    [{ path: '/vendedores', element: <SellersRoute /> }, { path: '/admin' }],
    (children) => (
      <>
        <Location />
        {children}
      </>
    ),
  )
  await loadTestRouter(router)
  return render(
    <BackendProvider backend={backend}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </BackendProvider>,
  )
}

describe('Seller portal access and workspace', () => {
  it('signs a Seller in with trimmed pasted credentials and opens their Price-list links', async () => {
    const seller: PanelUser = { id: 'u2', username: 'juan', role: 'seller' }
    const authenticate = vi.fn(async () => seller)
    await renderSellers({
      authenticate,
      getSession: async () => null,
      signOut: async () => {},
      observe: () => () => {},
    })

    expect(await screen.findByRole('heading', { name: 'Ingresá a tus links' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/^usuario$/i), { target: { value: ' Juan ' } })
    fireEvent.change(screen.getByLabelText(/^contraseña$/i), {
      target: { value: 'Xy3-k_9QpL2mZ0aB ' },
    })
    fireEvent.click(screen.getByRole('button', { name: /iniciar/i }))

    await waitFor(() => expect(authenticate).toHaveBeenCalledWith('Juan', 'Xy3-k_9QpL2mZ0aB'))
    expect(await screen.findByRole('heading', { level: 1, name: 'Mis links' })).toBeTruthy()
  })

  it('redirects a signed-in admin from the Seller portal to the admin panel', async () => {
    const admin: PanelUser = { id: 'u1', username: 'sanyi', role: 'admin' }
    await renderSellers({
      authenticate: async () => admin,
      getSession: async () => admin,
      signOut: async () => {},
      observe: () => () => {},
    })

    expect(await screen.findByTestId('location')).toHaveTextContent('/admin')
  })

  it('restricts a Seller to their own Price-list links and client activity metrics', async () => {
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
    await renderSellers(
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
    expect(screen.queryByRole('tab', { name: 'Productos' })).toBeNull()
    expect(await screen.findByText(/Vence en 3 días · 4 visitas/)).toBeTruthy()
    const products = (await screen.findByText('Productos')).closest('div')
    expect(products?.textContent).toBe('9Productos')
    expect(screen.queryByRole('button', { name: 'Nunca' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Borrar link/ })).toBeNull()

    fireEvent.change(screen.getByLabelText('Nombre del cliente'), {
      target: { value: 'Sonido Gómez' },
    })
    fireEvent.click(screen.getByRole('button', { name: '15 días' }))
    fireEvent.click(screen.getByRole('button', { name: /Crear/ }))
    await waitFor(() => expect(createLink).toHaveBeenCalledWith('Sonido Gómez', 15))
    await waitFor(() => expect(screen.getByLabelText('Nombre del cliente')).toHaveValue(''))
  })
})
