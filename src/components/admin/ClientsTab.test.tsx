import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import { AdminWriteProvider } from '@/hooks/use-admin-write'
import { parseSiteSettings } from '@/lib/site-settings'
import type { SiteSectionUpdate, SiteSettingsRow } from '@/lib/site-settings'
import { testBackend } from '@/test/backend'
import { ClientsTab } from './ClientsTab'

describe('ClientsTab', () => {
  it('starts hidden and saves visibility when the admin turns it on', async () => {
    let rows: Array<SiteSettingsRow> = [
      { key: 'clients', value: [{ id: 'c1', company: 'Co', logo: '', link: '' }] },
    ]
    const save = vi.fn(async (update: SiteSectionUpdate) => {
      rows = [...rows, { key: update.key, value: update.value }]
      return update
    })
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const backend = testBackend({
      catalog: { loadSiteSettings: async () => parseSiteSettings(rows) },
      siteSections: { save },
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
    render(
      <BackendProvider backend={backend}>
        <QueryClientProvider client={queryClient}>
          <AdminWriteProvider>
            <ClientsTab />
          </AdminWriteProvider>
        </QueryClientProvider>
      </BackendProvider>,
    )
    const toggle = await screen.findByRole('switch', { name: 'Mostrar en el inicio' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(toggle)
    await waitFor(() => expect(save).toHaveBeenCalledWith({ key: 'clients_visible', value: true }))
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'))
  })
})
