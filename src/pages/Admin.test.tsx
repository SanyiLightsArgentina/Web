import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import type { AdminAuthStore, PanelUser } from '@/lib/auth'
import { defaultSettings } from '@/lib/site-settings'
import { testBackend } from '@/test/backend'
import AdminRoute from './Admin'

function Location() {
  return <p data-testid="location">{useLocation().pathname}</p>
}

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
          <Routes>
            <Route path="/admin" element={<AdminRoute />} />
            <Route path="*" element={<Location />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </BackendProvider>,
  )
}

describe('AdminRoute', () => {
  it('renders the login form when signed out and opens the workspace after sign-in', async () => {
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
  })

  it('sends a signed-in seller to their own login page', async () => {
    const seller: PanelUser = { id: 'u2', username: 'juan', role: 'seller' }
    renderAdmin({
      authenticate: async () => seller,
      getSession: async () => seller,
      signOut: async () => {},
      observe: () => () => {},
    })

    expect(await screen.findByTestId('location')).toHaveTextContent('/vendedores')
  })
})
