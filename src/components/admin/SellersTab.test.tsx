import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import { AdminWriteProvider } from '@/hooks/use-admin-write'
import { testBackend } from '@/test/backend'
import type { SellerAccount } from '@/lib/sellers'
import { SellersTab, accessMessage } from './SellersTab'

const juan: SellerAccount = {
  id: 's1',
  username: 'juan',
  created_at: '2026-11-01T12:00:00Z',
  last_sign_in_at: null,
  disabled: false,
}

function renderTab(sellers: Parameters<typeof testBackend>[0]['sellers']) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const backend = testBackend({ sellers, priceList: { loadLinks: async () => [] } })
  return render(
    <BackendProvider backend={backend}>
      <QueryClientProvider client={queryClient}>
        <AdminWriteProvider>
          <SellersTab />
        </AdminWriteProvider>
      </QueryClientProvider>
    </BackendProvider>,
  )
}

describe('SellersTab', () => {
  it('creates a seller and shows the password once', async () => {
    const create = vi.fn(async (username: string) => ({
      seller: { ...juan, id: 's2', username },
      password: 'secreta123',
    }))
    renderTab({ list: async () => [juan], create })

    expect(await screen.findByText('juan')).toBeTruthy()
    expect(screen.getByText(/Todavía no entró · 0 links activos/)).toBeTruthy()

    const input = screen.getByLabelText('Usuario')
    fireEvent.change(input, { target: { value: 'Ana Pérez' } })
    expect(screen.getByRole('button', { name: /Crear/ })).toBeDisabled()
    fireEvent.change(input, { target: { value: 'Ana_Perez' } })
    fireEvent.click(screen.getByRole('button', { name: /Crear/ }))

    await waitFor(() => expect(create).toHaveBeenCalledWith('ana_perez'))
    expect(await screen.findByText('secreta123')).toBeTruthy()
  })

  it('switches a seller off', async () => {
    const setDisabled = vi.fn(async () => {})
    renderTab({ list: async () => [juan], setDisabled })
    fireEvent.click(await screen.findByRole('switch', { name: 'Cuenta de juan activa' }))
    await waitFor(() => expect(setDisabled).toHaveBeenCalledWith('juan', true))
  })
})

describe('accessMessage', () => {
  it('has where to sign in, the user and the password', () => {
    expect(accessMessage('https://sanyi.com.ar', 'juan', 'x1')).toBe(
      'Tu acceso a Sanyi Lights para mandar la lista de precios:\nhttps://sanyi.com.ar/admin\nUsuario: juan\nContraseña: x1',
    )
  })
})
