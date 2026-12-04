import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import type { AdminAuthStore, AdminUser } from '@/lib/auth'
import { isTrackingOptedOut, setTrackingOptOut } from '@/lib/site-metrics'
import { defaultSettings } from '@/lib/site-settings'
import { testBackend } from '@/test/backend'
import AdminRoute from './Admin'

function renderAdmin(auth: AdminAuthStore) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const backend = testBackend({
    auth,
    catalog: {
      loadProducts: async () => [],
      loadCategories: async () => [],
      loadSiteSettings: async () => defaultSettings,
    },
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
    const admin: AdminUser = { id: 'u1', username: 'sanyi', role: 'admin' }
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
})
