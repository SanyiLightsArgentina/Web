import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import { AdminWriteProvider } from '@/hooks/use-admin-write'
import { testBackend } from '@/test/backend'
import type { PriceListLink } from '@/lib/price-list'
import { PriceListTab } from './PriceListTab'

const link = (id: string, revoked_at: string | null): PriceListLink => ({
  id,
  token: `t-${id}`,
  label: `Cliente ${id}`,
  created_at: '2026-12-01T12:00:00Z',
  revoked_at,
  invalidated: false,
  expires_at: null,
  seller: null,
})

describe('PriceListTab upload', () => {
  it('warns that publishing takes the active links down, then shows them revoked', async () => {
    let links = [link('a', null), link('b', null), link('c', '2026-12-02T12:00:00Z')]
    const replaceAll = vi.fn(async () => {
      links = links.map((entry) => ({ ...entry, revoked_at: entry.revoked_at ?? 'now' }))
      return 1
    })
    const backend = testBackend({
      priceList: {
        loadItems: async () => [],
        loadSettings: async () => ({ updated_on: '2026-12-01', sectors: [] }),
        loadLinks: async () => links,
        loadItemImages: async () => [],
        replaceAll,
      },
      metrics: { loadLinks: async () => [] },
      media: {
        start: () => ({
          upload: async () => '',
          discard: async () => {},
          publish: async (_previous, write) => {
            await write()
          },
        }),
      },
    })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <BackendProvider backend={backend}>
        <QueryClientProvider client={queryClient}>
          <AdminWriteProvider>
            <PriceListTab />
          </AdminWriteProvider>
        </QueryClientProvider>
      </BackendProvider>,
    )

    expect(await screen.findByText('Cliente a')).toBeTruthy()
    const csv = new File(['sector,familia,nombre,precio\nLuces,Beam,A,100'], 'lista.csv')
    fireEvent.change(screen.getByLabelText('Elegir planilla'), { target: { files: [csv] } })

    expect(await screen.findByText(/Al publicar se dan de baja los 2 links activos/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Publicar lista' }))

    await waitFor(() => expect(replaceAll).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryAllByText(/Desactivado/).length).toBe(3))
  })
})
