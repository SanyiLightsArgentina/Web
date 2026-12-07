import { describe, expect, it, vi } from 'bun:test'
import {
  channelFor,
  createMemoryTrackingSession,
  createSupabaseSiteMetrics,
  isAutomatedVisit,
  normalizeSearch,
  pageFor,
  periodDays,
  routeTemplateFor,
  summarizeMetrics,
  summarizeWebVitals,
  todayInBuenosAires,
  topAttribution,
} from './site-metrics'
import type { SiteMetrics, WebVitalsReport } from './site-metrics'

describe('Classifying visited pages for Site metrics', () => {
  it('maps public site URLs to their corresponding metric page sections', () => {
    expect(pageFor('/')).toBe('home')
    expect(pageFor('/productos')).toBe('catalog')
    expect(pageFor('/producto/SPL-LED-800')).toBe('product')
    expect(pageFor('/about')).toBe('about')
    expect(pageFor('/videos')).toBe('videos')
    expect(pageFor('/soporte')).toBe('support')
    expect(pageFor('/lista/k7Qm2xVp9LrT4wNa')).toBe('price_list')
    expect(pageFor('/no-existe')).toBe('other')
  })

  it('excludes admin, Seller panel, and redirect URLs from Site metrics', () => {
    expect(pageFor('/admin')).toBeNull()
    expect(pageFor('/vendedores')).toBeNull()
    expect(pageFor('/vendedoresx')).toBe('other')
    expect(pageFor('/products')).toBeNull()
    expect(pageFor('/download-center')).toBeNull()
  })
})

describe('Anonymizing route templates for performance metrics', () => {
  it('strips Product models, private Price-list link tokens, and query strings from route labels', () => {
    expect(routeTemplateFor('/')).toBe('/')
    expect(routeTemplateFor('/productos')).toBe('/productos')
    expect(routeTemplateFor('/productos/')).toBe('/productos')
    expect(routeTemplateFor('/producto/SPL-LED-800')).toBe('/producto/$model')
    expect(routeTemplateFor('/producto/RGB.Laser%20Pro')).toBe('/producto/$model')
    expect(routeTemplateFor('/producto/SPL-LED-800?utm_source=ig')).toBe('/producto/$model')
    expect(routeTemplateFor('/lista/k7Qm2xVp9LrT4wNa')).toBe('/lista/$token')
    expect(routeTemplateFor('/lista/k7Qm2xVp9LrT4wNa?x=1#top')).toBe('/lista/$token')
    expect(routeTemplateFor('/about')).toBe('/about')
    expect(routeTemplateFor('/videos')).toBe('/videos')
    expect(routeTemplateFor('/soporte')).toBe('/soporte')
  })

  it('excludes panel and redirect URLs and groups unknown paths under a single fallback route', () => {
    expect(routeTemplateFor('/admin')).toBeNull()
    expect(routeTemplateFor('/admin/productos')).toBeNull()
    expect(routeTemplateFor('/vendedores')).toBeNull()
    expect(routeTemplateFor('/products')).toBeNull()
    expect(routeTemplateFor('/download-center')).toBeNull()
    expect(routeTemplateFor('/no-existe')).toBe('/$')
    expect(routeTemplateFor('/producto/a/b')).toBe('/$')
  })
})

const visit = (referrer: string, extra: { pathname?: string; search?: string } = {}) =>
  channelFor({
    pathname: extra.pathname ?? '/',
    search: extra.search ?? '',
    referrer,
    origin: 'https://sanyi.com.ar',
  })

describe('Attributing visitor referral channels', () => {
  it('identifies search engines and social networks from the referring URL', () => {
    expect(visit('https://www.google.com/')).toBe('google')
    expect(visit('https://www.google.com.ar/')).toBe('google')
    expect(visit('https://duckduckgo.com/')).toBe('search')
    expect(visit('https://l.instagram.com/?u=x')).toBe('instagram')
    expect(visit('https://m.facebook.com/')).toBe('facebook')
    expect(visit('https://youtu.be/abc')).toBe('youtube')
    expect(visit('https://some-blog.com/post')).toBe('other')
  })

  it('classifies missing, same-site, and malformed referrers as direct traffic', () => {
    expect(visit('')).toBe('direct')
    expect(visit('https://sanyi.com.ar/productos')).toBe('direct')
    expect(visit('not a url')).toBe('direct')
  })

  it('prioritizes Price-list link attribution first, then campaign tags, over the referrer', () => {
    expect(visit('https://www.google.com/', { pathname: '/lista/abc' })).toBe('price_list')
    expect(visit('', { search: '?utm_source=ig' })).toBe('instagram')
    expect(visit('', { search: '?utm_source=WhatsApp' })).toBe('whatsapp')
    expect(visit('', { search: '?utm_source=newsletter' })).toBe('other')
  })
})

describe('Normalizing catalog search queries for Site metrics', () => {
  it('trims, lowercases, drops single-letter searches, and truncates safely by Unicode character', () => {
    expect(normalizeSearch('  Beam   260 ')).toBe('beam 260')
    expect(normalizeSearch('b')).toBeNull()
    const boundary = `${'a'.repeat(79)}💡z`
    expect(normalizeSearch(boundary)).toBe(`${'a'.repeat(79)}💡`)
  })
})

describe('Summarizing Site metrics reports', () => {
  it('totals visits and Price-list referrals and merges popular and zero-result searches', () => {
    const metrics: SiteMetrics = {
      totals: {
        product_views: 10,
        price_item_views: 5,
        searches: 20,
        price_list_views: 4,
        whatsapp_clicks: 2,
        quote_adds: 1,
        page_views: 30,
        visits: 12,
        visitors: 9,
      },
      daily: [],
      pages: [],
      channels: [
        { channel: 'direct', visits: 7 },
        { channel: 'google', visits: 5 },
      ],
      top_categories: [],
      top_products: [],
      top_price_items: [],
      top_searches: [
        { query: 'beam', count: 5, results: 3 },
        { query: 'laser', count: 3, results: 0 },
      ],
      empty_searches: [
        { query: 'beam', count: 1 },
        { query: 'humo', count: 6 },
      ],
      links: [
        {
          link_id: 'l1',
          opens: 3,
          visitors: 2,
          item_views: 4,
          product_views: 2,
          whatsapp_clicks: 1,
          last_seen: '2026-12-01T00:00:00Z',
        },
        {
          link_id: 'l2',
          opens: 1,
          visitors: 1,
          item_views: 2,
          product_views: 5,
          whatsapp_clicks: 0,
          last_seen: '2026-12-02T00:00:00Z',
        },
      ],
    }

    expect(summarizeMetrics(metrics)).toEqual({
      toSite: 7,
      visits: 12,
      searched: [
        { label: 'humo', value: 6, alert: true },
        { label: 'beam', value: 5, alert: true },
        { label: 'laser', value: 3, alert: true },
      ],
    })
  })
})

const phone =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const automated = (userAgent: string, webdriver = false, hostname = 'sanyilights.com.ar') =>
  isAutomatedVisit({ userAgent, webdriver, hostname })

describe('Filtering out automated traffic', () => {
  it('counts real mobile and desktop browsers including devices whose names contain "bot"', () => {
    expect(automated(phone)).toBe(false)
    expect(
      automated(
        'Mozilla/5.0 (Linux; Android 10; CUBOT_X30 Build/QP1A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe(false)
    expect(automated(phone, false, 'sanyi-web.vercel.app')).toBe(false)
  })

  it('ignores search crawlers, headless browsers, automated drivers, and local development hosts', () => {
    expect(
      automated(
        'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      ),
    ).toBe(true)
    expect(
      automated('Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/131.0.0.0 Safari/537.36'),
    ).toBe(true)
    expect(
      automated('Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)'),
    ).toBe(true)
    expect(automated(phone, true)).toBe(true)
    expect(automated(phone, false, 'localhost')).toBe(true)
    expect(automated(phone, false, '127.0.0.1')).toBe(true)
  })
})

describe('Building daily Site metrics timelines', () => {
  const daily = [
    { day: '2026-12-02', views: 40, visitors: 25 },
    { day: '2026-12-04', views: 120, visitors: 69 },
  ]

  it('fills every day in the selected 7- or 30-day period even when few days have data', () => {
    const week = periodDays({ daily, tracking_since: '2026-12-02' }, 7, '2026-12-04')
    const month = periodDays({ daily, tracking_since: '2026-12-02' }, 30, '2026-12-04')
    expect(week.rows).toHaveLength(7)
    expect(month.rows).toHaveLength(30)
    expect(week.rows[0].day).toBe('2026-11-28')
    expect(month.rows.at(-1)?.day).toBe('2026-12-04')
    expect(month.historyDays).toBe(3)
  })

  it('distinguishes days before tracking began from measured days with zero visits', () => {
    const { rows } = periodDays({ daily, tracking_since: '2026-12-02' }, 7, '2026-12-04')
    expect(rows.map((row) => row.measured)).toEqual([false, false, false, false, true, true, true])
    expect(rows[5]).toEqual({ day: '2026-12-03', views: 0, visitors: 0, measured: true })
  })

  it('reports total tracked history length across periods', () => {
    const result = periodDays({ daily, tracking_since: '2026-10-01' }, 30, '2026-12-04')
    expect(result.historyDays).toBe(65)
    expect(result.rows.every((row) => row.measured)).toBe(true)
  })

  it('treats all days as measured when no tracking start date is recorded', () => {
    const result = periodDays({ daily }, 7, '2026-12-04')
    expect(result.since).toBeNull()
    expect(result.historyDays).toBeNull()
    expect(result.rows.every((row) => row.measured)).toBe(true)
  })

  it('retains a boundary day returned just before the requested period', () => {
    const { rows } = periodDays({ daily, tracking_since: '2026-12-02' }, 2, '2026-12-04')
    expect(rows.map((row) => row.day)).toEqual(['2026-12-02', '2026-12-03', '2026-12-04'])
  })

  it('determines the current reporting day using Buenos Aires local time', () => {
    expect(todayInBuenosAires(new Date('2026-12-05T01:30:00Z'))).toBe('2026-12-04')
  })
})

function fakeClient(
  response: { data?: unknown; error?: unknown } = { data: null, error: null },
  rpcImpl?: () => Promise<{ data?: unknown; error?: unknown }>,
) {
  const rpc = vi.fn(rpcImpl ?? (async () => response))
  const client: any = { rpc }
  return { client, rpc }
}

describe('Recording and loading Site metrics', () => {
  it('ignores Site metrics events from automated browsers', async () => {
    const { client, rpc } = fakeClient()
    await createSupabaseSiteMetrics(client, createMemoryTrackingSession({ visitorId: null })).track(
      { kind: 'whatsapp_click' },
    )

    expect(rpc).not.toHaveBeenCalled()
  })

  it('normalizes search events and ignores single-character queries', async () => {
    const { client, rpc } = fakeClient()
    const store = createSupabaseSiteMetrics(client, createMemoryTrackingSession())

    await store.track({ kind: 'search', query: '  Beam   380 ', results: 4 })
    expect(rpc).toHaveBeenCalledWith(
      'track_site_event',
      expect.objectContaining({ p_kind: 'search', p_query: 'beam 380', p_results: 4 }),
    )

    rpc.mockClear()
    await store.track({ kind: 'search', query: 'b', results: 0 })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('fails silently when recording a Site metrics event encounters a network error', async () => {
    const rpc = vi.fn(async () => {
      throw new Error('offline')
    })
    const client: any = { rpc }
    const store = createSupabaseSiteMetrics(client, createMemoryTrackingSession())

    await expect(store.track({ kind: 'whatsapp_click' })).resolves.toBeUndefined()
  })

  it('reports an error when the Site metrics report fails to load or is malformed', async () => {
    const failed = fakeClient({ data: null, error: { message: 'offline' } })
    await expect(createSupabaseSiteMetrics(failed.client).load(7)).rejects.toThrow(
      'No se pudieron cargar las métricas',
    )
    const malformed = fakeClient({ data: { daily: [] }, error: null })
    await expect(createSupabaseSiteMetrics(malformed.client).load(7)).rejects.toThrow(
      'No se pudieron cargar las métricas',
    )
  })

  it('reports an error when per-link Price list metrics fail to load or are malformed', async () => {
    const failed = fakeClient({ data: null, error: { message: 'offline' } })
    await expect(createSupabaseSiteMetrics(failed.client).loadLinks(30)).rejects.toThrow(
      'No se pudieron cargar las métricas',
    )
    const malformed = fakeClient({ data: [{}], error: null })
    await expect(createSupabaseSiteMetrics(malformed.client).loadLinks(30)).rejects.toThrow(
      'No se pudieron cargar las métricas',
    )
  })

  it('ignores Web Vitals from automated browsers and fails silently on network errors', async () => {
    const { client, rpc } = fakeClient()
    const automated = createSupabaseSiteMetrics(
      client,
      createMemoryTrackingSession({ visitorId: null }),
    )
    await automated.recordWebVital({
      metric: 'cls',
      value: 0.1,
      route: '/',
      release: 'dev',
      renderer: 'react-dom',
      attribution: '',
    })
    expect(rpc).not.toHaveBeenCalled()

    const { client: offline } = fakeClient(undefined, async () => {
      throw new Error('offline')
    })
    const store = createSupabaseSiteMetrics(offline, createMemoryTrackingSession())
    await expect(
      store.recordWebVital({
        metric: 'inp',
        value: 120,
        route: '/productos',
        release: 'dev',
        renderer: 'react-dom',
        attribution: 'button.cta',
      }),
    ).resolves.toBeUndefined()
  })

  it('loads field performance metrics and rejects malformed responses', async () => {
    const vitals: WebVitalsReport = {
      since: '2026-12-01',
      rows: [
        {
          route: '/producto/$model',
          release: 'abc1234',
          renderer: 'react-dom',
          metric: 'lcp',
          samples: 10,
          p75: 2500,
        },
      ],
      attribution: [],
    }
    const { client, rpc } = fakeClient({ data: vitals, error: null })
    expect(await createSupabaseSiteMetrics(client).loadWebVitals(30)).toEqual(vitals)
    expect(rpc).toHaveBeenCalledWith('web_vitals_metrics', { p_days: 30 })

    const failed = fakeClient({ data: null, error: { message: 'offline' } })
    await expect(createSupabaseSiteMetrics(failed.client).loadWebVitals(30)).rejects.toThrow(
      'No se pudieron cargar las métricas',
    )
    const malformed = fakeClient({ data: { rows: 'nope' }, error: null })
    await expect(createSupabaseSiteMetrics(malformed.client).loadWebVitals(30)).rejects.toThrow(
      'No se pudieron cargar las métricas',
    )
  })
})

describe('Summarizing field Web Vitals', () => {
  it('groups field Web Vitals by route, release, and renderer using LCP sample counts', () => {
    const data: WebVitalsReport = {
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
          route: '/productos',
          release: 'abc1234',
          renderer: 'redact',
          metric: 'cls',
          samples: 12,
          p75: 0.1,
        },
      ],
      attribution: [],
    }

    expect(summarizeWebVitals(data)).toEqual([
      {
        route: '/producto/$model',
        release: 'abc1234',
        renderer: 'react-dom',
        samples: 40,
        values: { lcp: 2500, inp: 200 },
      },
      {
        route: '/productos',
        release: 'abc1234',
        renderer: 'redact',
        samples: 12,
        values: { cls: 0.1 },
      },
    ])
  })

  it('formats the slowest reported element for each metric in canonical order', () => {
    const data: WebVitalsReport = {
      since: null,
      rows: [],
      attribution: [
        { metric: 'inp', attribution: 'button.cta', samples: 8 },
        { metric: 'lcp', attribution: 'img#hero', samples: 12 },
        { metric: 'lcp', attribution: 'img#other', samples: 4 },
      ],
    }

    expect(topAttribution(data)).toBe('LCP img#hero · INP button.cta')
  })
})
