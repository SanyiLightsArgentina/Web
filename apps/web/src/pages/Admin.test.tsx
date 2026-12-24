import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, useLocation } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import type { PanelUser } from '@sanyi/core/auth'
import { defaultSettings } from '@sanyi/core/site-settings'
import type { AdminAuthStore } from '@/lib/auth'
import { testBackend } from '@/test/backend'
import { createTestRouter, loadTestRouter } from '@/test/router'
import AdminRoute from './Admin'

function Location() {
  return <p data-testid="location">{useLocation().pathname}</p>
}

async function renderAdmin(
  auth: AdminAuthStore,
  parts: Parameters<typeof testBackend>[0] = {},
  entry = '/admin',
) {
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
  const router = createTestRouter(
    entry,
    [{ path: '/admin', element: <AdminRoute /> }, { path: '/vendedores' }],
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

describe('Admin panel access and navigation', () => {
  it('shows the login screen when signed out and opens the admin workspace after signing in', async () => {
    const admin: PanelUser = { id: 'u1', username: 'sanyi', role: 'admin' }
    const authenticate = vi.fn(async () => admin)
    const auth: AdminAuthStore = {
      authenticate,
      getSession: async () => null,
      signOut: async () => {},
      observe: () => () => {},
    }

    await renderAdmin(auth)

    const userInput = await screen.findByLabelText(/^usuario$/i)
    const passInput = screen.getByLabelText(/^contraseña$/i)
    fireEvent.change(userInput, { target: { value: 'sanyi' } })
    fireEvent.change(passInput, { target: { value: 'secret' } })
    fireEvent.click(screen.getByRole('button', { name: /ingresar|iniciar/i }))

    await waitFor(() => {
      expect(authenticate).toHaveBeenCalledWith('sanyi', 'secret')
    })
    await screen.findByRole('heading', { level: 1 })
  })

  it('opens the requested admin section when visiting a direct tab URL', async () => {
    const admin: PanelUser = { id: 'u1', username: 'sanyi', role: 'admin' }
    await renderAdmin(
      {
        authenticate: async () => admin,
        getSession: async () => admin,
        signOut: async () => {},
        observe: () => () => {},
      },
      {},
      '/admin?tab=overview',
    )

    expect(await screen.findByText('Total Productos')).toBeTruthy()
  })

  it('redirects a signed-in Seller away from the admin panel to the Seller portal', async () => {
    const seller: PanelUser = { id: 'u2', username: 'juan', role: 'seller' }
    await renderAdmin({
      authenticate: async () => seller,
      getSession: async () => seller,
      signOut: async () => {},
      observe: () => () => {},
    })

    expect(await screen.findByTestId('location')).toHaveTextContent('/vendedores')
  })
})
