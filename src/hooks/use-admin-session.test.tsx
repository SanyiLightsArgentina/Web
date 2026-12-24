import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import { useToast } from '@/hooks/use-toast'
import type { PanelUser } from '@sanyi/core/auth'
import type { AdminAuthStore } from '@/lib/auth'
import { queryKeys } from '@/lib/queries'
import { testBackend } from '@/test/backend'
import { useAdminSession } from './use-admin-session'

const admin: PanelUser = { id: 'u1', username: 'sanyi', role: 'admin' }
const seller: PanelUser = { id: 'u2', username: 'juan', role: 'seller' }

const PANEL_KEYS = [
  queryKeys.priceListLinks,
  queryKeys.priceListItems,
  queryKeys.priceListSettings,
  queryKeys.sellers,
  queryKeys.linkMetrics(30),
  queryKeys.siteMetrics(7),
]

function seedPanel(client: QueryClient) {
  for (const queryKey of PANEL_KEYS) {
    client.setQueryData(queryKey, { private: true })
  }
}

function expectPanelEvicted(client: QueryClient) {
  for (const queryKey of PANEL_KEYS) {
    expect(client.getQueryData(queryKey)).toBeUndefined()
  }
}

function fakeAuth(initial: PanelUser | null, overrides: Partial<AdminAuthStore> = {}) {
  let emit: ((user: PanelUser | null) => void) | null = null
  const auth: AdminAuthStore = {
    authenticate: async () => {
      throw new Error('authenticate was not provided')
    },
    getSession: async () => initial,
    signOut: async () => {},
    observe: (onChange) => {
      emit = onChange
      return () => {
        emit = null
      }
    },
    ...overrides,
  }
  return { auth, emit: (user: PanelUser | null) => emit?.(user) }
}

/** Renders the module's toast state so failures can be asserted like a person sees them. */
function ToastProbe() {
  const { toasts } = useToast()
  return (
    <div>
      {toasts.map((toast) => (
        <div key={toast.id}>
          <span>{toast.title}</span>
          <span>{toast.description}</span>
        </div>
      ))}
    </div>
  )
}

function wrapperFor(client: QueryClient, auth: AdminAuthStore) {
  const backend = testBackend({ auth })
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <BackendProvider backend={backend}>
        {children}
        <ToastProbe />
      </BackendProvider>
    </QueryClientProvider>
  )
}

function harness(auth: AdminAuthStore) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const hook = renderHook(() => useAdminSession(), { wrapper: wrapperFor(client, auth) })
  return { client, ...hook }
}

describe('Panel session lifecycle', () => {
  it('clears cached private panel data when signing out', async () => {
    const { auth } = fakeAuth(admin)
    const { client, result } = harness(auth)

    await waitFor(() => expect(result.current.status).toBe('signed-in'))
    seedPanel(client)
    await act(async () => {
      await result.current.logout()
    })

    expect(result.current.status).toBe('signed-out')
    expectPanelEvicted(client)
  })

  it('clears cached private panel data when switching to a different account', async () => {
    const { auth, emit } = fakeAuth(admin)
    const { client, result } = harness(auth)

    await waitFor(() => expect(result.current.status).toBe('signed-in'))
    seedPanel(client)

    act(() => emit(seller))

    await waitFor(() => expect(result.current.user).toEqual(seller))
    expectPanelEvicted(client)

    // Observing the same account again is not an account switch: keep its cache.
    client.setQueryData(queryKeys.sellers, ['own'])
    act(() => emit(seller))
    expect(client.getQueryData(queryKeys.sellers)).toEqual(['own'])
  })

  it('keeps the active session and alerts the user when sign-out fails', async () => {
    const { auth } = fakeAuth(admin, {
      signOut: async () => {
        throw new Error('Sin red')
      },
    })
    const { client, result } = harness(auth)

    await waitFor(() => expect(result.current.status).toBe('signed-in'))
    seedPanel(client)
    await act(async () => {
      await result.current.logout()
    })

    expect(result.current.status).toBe('signed-in')
    expect(result.current.user).toEqual(admin)
    expect(client.getQueryData(queryKeys.sellers)).toEqual({ private: true })
    expect(screen.getByText('No se pudo cerrar la sesión')).toBeTruthy()
    expect(screen.getByText('Sin red')).toBeTruthy()
  })

  it('unlocks the login form after a failed sign-in attempt', async () => {
    const { auth } = fakeAuth(null, {
      authenticate: async () => {
        throw new Error('Credenciales inválidas')
      },
    })
    const { result } = harness(auth)
    await waitFor(() => expect(result.current.status).toBe('signed-out'))

    let failure: unknown
    await act(async () => {
      try {
        await result.current.login('sanyi', 'mala')
      } catch (error) {
        failure = error
      }
    })

    expect(failure instanceof Error && failure.message).toBe('Credenciales inválidas')
    expect(result.current.isLoggingIn).toBe(false)
  })
})
