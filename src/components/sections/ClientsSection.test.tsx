import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import { queryKeys } from '@/lib/queries'
import { parseSiteSettings } from '@/lib/site-settings'
import type { SiteSettingsRow } from '@/lib/site-settings'
import { testBackend } from '@/test/backend'
import { ClientsSection } from './ClientsSection'

const clients = [{ id: 'c1', company: 'Teatro Colón', logo: '', link: '' }]

function renderSection(rows: Array<SiteSettingsRow>) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // Seeded, so the section renders with the settings already loaded.
  queryClient.setQueryData(queryKeys.siteSettings, parseSiteSettings(rows))
  const backend = testBackend({
    catalog: { loadSiteSettings: async () => parseSiteSettings(rows) },
  })
  return render(
    <BackendProvider backend={backend}>
      <QueryClientProvider client={queryClient}>
        <ClientsSection />
      </QueryClientProvider>
    </BackendProvider>,
  )
}

describe('ClientsSection', () => {
  it('stays hidden by default, even with clients loaded', () => {
    renderSection([{ key: 'clients', value: clients }])
    expect(screen.queryByText('Teatro Colón')).toBeNull()
    expect(screen.queryByRole('heading', { name: /Empresas que trabajan/ })).toBeNull()
  })

  it('shows the clients once an admin makes the section visible', async () => {
    renderSection([
      { key: 'clients', value: clients },
      { key: 'clients_visible', value: true },
    ])
    expect(await screen.findByText('Teatro Colón')).toBeTruthy()
  })
})
