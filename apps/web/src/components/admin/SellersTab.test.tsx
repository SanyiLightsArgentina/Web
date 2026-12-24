import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import { AdminWriteProvider } from '@/hooks/use-admin-write'
import { testBackend } from '@/test/backend'
import type { PriceListLink } from '@sanyi/core/price-list'
import type { SellerAccount } from '@sanyi/core/sellers'
import { SellersTab } from './SellersTab'

const juan: SellerAccount = {
  id: 's1',
  username: 'juan',
  created_at: '2026-11-01T12:00:00Z',
  last_sign_in_at: null,
  disabled: false,
}

const activeLink: PriceListLink = {
  id: 'l1',
  token: 't1',
  label: 'Cliente',
  seller: 'juan',
  created_at: '2026-11-01T12:00:00Z',
  expires_at: null,
  revoked_at: null,
  invalidated: false,
}

function renderTab(
  sellers: Parameters<typeof testBackend>[0]['sellers'],
  links: Array<PriceListLink> = [],
) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const backend = testBackend({ sellers, priceList: { loadLinks: async () => links } })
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

describe('Managing Seller accounts', () => {
  it('creates a Seller account and displays the generated password once', async () => {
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

  it('displays each Seller last sign-in date and counts only their active Price-list links', async () => {
    const signedIn = { ...juan, last_sign_in_at: '2026-08-09T12:00:00' }
    const ana = { ...juan, id: 's2', username: 'ana' }
    renderTab({ list: async () => [signedIn, ana] }, [
      activeLink,
      { ...activeLink, id: 'l2', expires_at: '2000-01-01T00:00:00Z' },
      { ...activeLink, id: 'l3', revoked_at: '2026-11-02T12:00:00Z' },
      { ...activeLink, id: 'l4', invalidated: true },
      { ...activeLink, id: 'l5', seller: null },
      { ...activeLink, id: 'l6', seller: 'otro' },
    ])

    expect(await screen.findByText('Último ingreso 9 ago · 1 link activo')).toBeVisible()
    expect(screen.getByText('Todavía no entró · 0 links activos')).toBeVisible()
  })

  it('updates a Seller active link count automatically when a link expires', async () => {
    renderTab({ list: async () => [juan] }, [
      { ...activeLink, expires_at: new Date(Date.now() + 750).toISOString() },
    ])

    expect(await screen.findByText('Todavía no entró · 1 link activo')).toBeVisible()
    expect(await screen.findByText('Todavía no entró · 0 links activos')).toBeVisible()
  })
})
