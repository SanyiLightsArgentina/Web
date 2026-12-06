import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import type { PriceListLink } from '@/lib/price-list'
import { todayInBuenosAires } from '@/lib/site-metrics'
import type { LinkMetrics, SiteMetrics, WebVitalsReport } from '@/lib/site-metrics'
import { testBackend } from '@/test/backend'
import { MetricsTab } from './MetricsTab'

const priceLink = (id: string, label: string, seller: string | null): PriceListLink => ({
  id,
  token: `token-${id}`,
  label,
  created_at: '2026-12-01T12:00:00Z',
  revoked_at: null,
  invalidated: false,
  expires_at: null,
  seller,
})

const linkMetrics = (link_id: string): LinkMetrics => ({
  link_id,
  opens: 3,
  visitors: 2,
  item_views: 4,
  product_views: 1,
  whatsapp_clicks: 0,
  last_seen: new Date().toISOString(),
})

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

describe('MetricsTab', () => {
  it('renders the site-wide board and reloads it for each period', async () => {
    const load = vi.fn(async (_days: number) => siteMetrics())
    renderTab({ load })

    expect(await screen.findByText('Últimos 30 días')).toBeTruthy()
    expect(load).toHaveBeenCalledWith(30)
    expect(screen.getByText('Equipos vistos')).toBeTruthy()
    expect(screen.getByText('Consultas por WhatsApp')).toBeTruthy()
    expect(screen.getByText('agregados a cotización')).toBeTruthy()
    expect(screen.getByText('De dónde llegan')).toBeTruthy()
    expect(screen.getByText('Secciones más visitadas')).toBeTruthy()
    expect(screen.getByText('Ningún link abierto en este período.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '7 días' }))
    expect(await screen.findByText('Últimos 7 días')).toBeTruthy()
    expect(load).toHaveBeenCalledWith(7)

    fireEvent.click(screen.getByRole('button', { name: '90 días' }))
    expect(await screen.findByText('Últimos 90 días')).toBeTruthy()
    expect(load).toHaveBeenCalledWith(90)
  })

  it('keeps the activity path and date labels stable while moving the tooltip', async () => {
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

  it('joins each opened link with its seller and marks deleted links', async () => {
    renderTab({
      load: async () => siteMetrics({ links: [linkMetrics('l1'), linkMetrics('gone')] }),
      loadLinks: async () => [priceLink('l1', 'Cliente Pérez', 'Vendedor Juan')],
    })

    expect(await screen.findByText('Cliente Pérez · de Vendedor Juan')).toBeTruthy()
    expect(screen.getByText('Link eliminado')).toBeTruthy()
  })

  it('shows the error card and reloads on retry', async () => {
    let calls = 0
    const load = vi.fn(async (_days: number): Promise<SiteMetrics> => {
      calls += 1
      if (calls === 1) {
        throw new Error('sin red')
      }
      return siteMetrics()
    })
    renderTab({ load })

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('No se pudieron cargar las métricas.')

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))

    expect(await screen.findByText('Equipos vistos')).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('shows field p75 per route template and release, with the slow elements', async () => {
    const loadWebVitals = vi.fn(async (_days: number): Promise<WebVitalsReport> => ({
      since: '2026-12-01',
      rows: [
        {
          route: '/producto/$model',
          release: 'abc1234',
          renderer: 'react-dom',
          metric: 'lcp',
          samples: 40,
          p75: 2500,
        },
        {
          route: '/producto/$model',
          release: 'abc1234',
          renderer: 'react-dom',
          metric: 'inp',
          samples: 30,
          p75: 200,
        },
        {
          route: '/producto/$model',
          release: 'abc1234',
          renderer: 'react-dom',
          metric: 'cls',
          samples: 40,
          p75: 0.1,
        },
        {
          route: '/producto/$model',
          release: 'abc1234',
          renderer: 'react-dom',
          metric: 'ttfb',
          samples: 40,
          p75: 600,
        },
        {
          route: '/producto/$model',
          release: 'abc1234',
          renderer: 'react-dom',
          metric: 'nav',
          samples: 18,
          p75: 180,
        },
      ],
      attribution: [
        { metric: 'lcp', attribution: 'img#hero', samples: 12 },
        { metric: 'inp', attribution: 'button.cta', samples: 8 },
      ],
    }))
    renderTab({ load: async () => siteMetrics(), loadWebVitals })

    expect(await screen.findByText('Velocidad en el campo (p75)')).toBeTruthy()
    expect(await screen.findByText('/producto/$model')).toBeTruthy()
    expect(loadWebVitals).toHaveBeenCalledWith(30)
    expect(screen.getByText('abc1234')).toBeTruthy()
    expect(screen.getByText('2.50 s')).toBeTruthy()
    expect(screen.getByText('200 ms')).toBeTruthy()
    expect(screen.getByText('0.10')).toBeTruthy()
    expect(screen.getByText(/img#hero/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '7 días' }))
    await waitFor(() => expect(loadWebVitals).toHaveBeenCalledWith(7))
  })

  it('says when field samples have not arrived yet', async () => {
    renderTab({ load: async () => siteMetrics() })

    expect(await screen.findByText(/Todavía no hay muestras de campo/)).toBeTruthy()
  })
})
