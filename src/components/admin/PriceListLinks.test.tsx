import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, mock, spyOn } from 'bun:test'
import { AdminWriteProvider } from '@/hooks/use-admin-write'
import { BackendProvider } from '@/hooks/use-backend'
import type { Backend } from '@/lib/backend'
import type { PriceListLink } from '@sanyi/core/price-list'
import { testBackend } from '@/test/backend'
import { PriceListLinks } from './PriceListLinks'

function link(label: string, fields: Partial<PriceListLink> = {}): PriceListLink {
  return {
    id: label,
    label,
    token: 'private/token',
    created_at: '2026-12-01T12:00:00Z',
    expires_at: null,
    revoked_at: null,
    invalidated: false,
    seller: 'Lucía',
    ...fields,
  }
}

function renderLinks(backend: Backend) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <BackendProvider backend={backend}>
      <QueryClientProvider client={client}>
        <AdminWriteProvider>
          <PriceListLinks role="admin" />
        </AdminWriteProvider>
      </QueryClientProvider>
    </BackendProvider>,
  )
}

it('creates a Price-list link for the chosen duration, clears the client name, and copies the shareable URL', async () => {
  const saved = link('Hotel')
  const links: Array<PriceListLink> = []
  const createLink = mock(async () => {
    links.push(saved)
    return saved
  })
  const clipboard = spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
  try {
    renderLinks(
      testBackend({
        priceList: { loadLinks: async () => [...links], createLink },
        metrics: { loadLinks: async () => [] },
      }),
    )
    await screen.findByText('Creá un link por cliente y mandáselo por WhatsApp.')

    const name = screen.getByLabelText('Nombre del cliente')
    const submit = screen.getByRole('button', { name: 'Crear' })
    expect(submit).toBeDisabled()
    fireEvent.change(name, { target: { value: 'Hotel' } })
    fireEvent.click(screen.getByRole('button', { name: '15 días' }))
    fireEvent.click(submit)

    expect(await screen.findByText('Hotel')).toBeInTheDocument()
    await waitFor(() =>
      expect(clipboard).toHaveBeenCalledWith(`${window.location.origin}/lista/private%2Ftoken`),
    )
    expect(createLink).toHaveBeenCalledWith('Hotel', 15)
    expect(name).toHaveValue('')
    expect(submit).toBeDisabled()
  } finally {
    clipboard.mockRestore()
  }
})

it('shows active, expired, and revoked Price-list links and only allows sharing active ones', async () => {
  renderLinks(
    testBackend({
      priceList: {
        loadLinks: async () => [
          link('Vigente'),
          link('Vencido', { expires_at: new Date(2020, 0, 2).toISOString() }),
          link('Revocado', { revoked_at: '2026-12-02T12:00:00Z' }),
          link('Reemplazado', { invalidated: true }),
        ],
      },
      metrics: {
        loadLinks: async () => [
          {
            link_id: 'Vigente',
            opens: 1,
            visitors: 1,
            item_views: 0,
            product_views: 2,
            whatsapp_clicks: 0,
            last_seen: '2026-12-02T12:00:00Z',
          },
        ],
      },
    }),
  )

  expect(
    await screen.findByText('De Lucía · Sin vencimiento · 1 visita · 2 a la web'),
  ).toBeInTheDocument()
  expect(screen.getByText('De Lucía · Venció el 02/01')).toBeInTheDocument()
  expect(screen.getByText('De Lucía · Desactivado')).toBeInTheDocument()
  expect(screen.getByText('De Lucía · Lista reemplazada')).toBeInTheDocument()
  const list = screen.getByRole('list')
  const share = within(list).getByRole('link', { name: /por WhatsApp/ })
  expect(share).toHaveAccessibleName('Enviar a Vigente por WhatsApp')
  expect(share).toHaveAttribute(
    'href',
    `https://wa.me/?text=${encodeURIComponent(
      `Hola! Te paso la lista de precios actualizada de Sanyi Lights: ${window.location.origin}/lista/private%2Ftoken`,
    )}`,
  )
})
