import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import type { PriceListLink } from '@sanyi/core/price-list'
import type { SiteMetrics, WebVitalsReport } from '@sanyi/core/metrics'
import { todayInBuenosAires } from '@/lib/site-metrics'
import { testBackend } from '@/test/backend'
import { MetricsTab } from './MetricsTab'

const siteMetrics = (overrides: Partial<SiteMetrics> = {}): SiteMetrics => ({
  totals: {
    product_views: 7,
    price_item_views: 2,
    searches: 4,
    price_list_views: 5,
    whatsapp_clicks: 1,
    quote_adds: 3,
    page_views: 12,
    visits: 8,
    visitors: 6,
  },
  daily: [],
  tracking_since: null,
  pages: [{ page: 'home', views: 12 }],
  channels: [{ channel: 'direct', visits: 8 }],
  top_categories: [],
  top_products: [],
  top_price_items: [],
  top_searches: [],
  empty_searches: [],
  links: [],
  ...overrides,
})

const emptyVitals: WebVitalsReport = { since: null, rows: [], attribution: [] }

function renderTab({
  load,
  loadLinks = async () => [],
  loadWebVitals = async () => emptyVitals,
}: {
  load: (days: number) => Promise<SiteMetrics>
  loadLinks?: () => Promise<Array<PriceListLink>>
  loadWebVitals?: (days: number) => Promise<WebVitalsReport>
}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const backend = testBackend({ metrics: { load, loadWebVitals }, priceList: { loadLinks } })
  return render(
    <BackendProvider backend={backend}>
      <QueryClientProvider client={queryClient}>
        <MetricsTab />
      </QueryClientProvider>
    </BackendProvider>,
  )
}

describe('Site metrics activity chart', () => {
  it('keeps the activity chart and date labels stable while hovering across days', async () => {
    const today = todayInBuenosAires()
    const yesterdayDate = new Date(`${today}T12:00:00Z`)
    yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1)
    const yesterday = yesterdayDate.toISOString().slice(0, 10)
    const localToday = new Date(`${today}T12:00:00`)
    const localYesterday = new Date(`${yesterday}T12:00:00`)
    renderTab({
      load: async () =>
        siteMetrics({
          tracking_since: yesterday,
          daily: [
            { day: yesterday, views: 4, visitors: 1 },
            { day: today, views: 8, visitors: 2 },
          ],
        }),
    })

    const chart = await screen.findByRole('img', { name: 'páginas vistas por día' })
    const plot = chart.parentElement
    if (!plot) {
      throw new Error('Missing activity plot')
    }
    plot.getBoundingClientRect = () => new DOMRect(0, 0, 290, 220)
    const path = chart.querySelector('path[fill="none"]')
    const viewsPath = 'M965.5,110.0 L1000.0,0.0'
    expect(path).toHaveAttribute('d', viewsPath)

    const startDate = localYesterday.toLocaleDateString('es-AR', { day: 'numeric', month: 'long' })
    expect(screen.getByText(`medimos desde el ${startDate}`, { exact: true })).toBeInTheDocument()
    fireEvent.click(screen.getByText('Ver tabla'))
    const shortDate = localToday.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })
    expect(screen.getByRole('cell', { name: shortDate })).toBeInTheDocument()

    fireEvent.mouseMove(plot, { clientX: 0 })
    expect(screen.getByText('Sin datos: todavía no medíamos')).toBeInTheDocument()
    expect(path).toHaveAttribute('d', viewsPath)

    fireEvent.mouseMove(plot, { clientX: 290 })
    const longDate = localToday.toLocaleDateString('es-AR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    })
    const tooltip = screen.getByText(longDate)
    expect(tooltip.parentElement).toHaveTextContent('8 páginas vistas')
    expect(tooltip.parentElement).toHaveTextContent('2 visitantes')
    expect(screen.queryByText('Sin datos: todavía no medíamos')).toBeNull()
    expect(path).toHaveAttribute('d', viewsPath)

    fireEvent.mouseLeave(plot)
    expect(screen.queryByText(longDate)).toBeNull()
    expect(path).toHaveAttribute('d', viewsPath)

    fireEvent.click(screen.getByRole('button', { name: 'Visitantes' }))
    expect(path).toHaveAttribute('d', 'M965.5,165.0 L1000.0,110.0')
  })
})
