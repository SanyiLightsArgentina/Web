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

describe('pageFor', () => {
  it('groups paths into site sections', () => {
    expect(pageFor('/')).toBe('home')
    expect(pageFor('/productos')).toBe('catalog')
    expect(pageFor('/producto/SPL-LED-800')).toBe('product')
    expect(pageFor('/about')).toBe('about')
    expect(pageFor('/videos')).toBe('videos')
    expect(pageFor('/soporte')).toBe('support')
    expect(pageFor('/lista/k7Qm2xVp9LrT4wNa')).toBe('price_list')
    expect(pageFor('/no-existe')).toBe('other')
  })

  it('skips the panel and paths that only redirect', () => {
    expect(pageFor('/admin')).toBeNull()
    expect(pageFor('/vendedores')).toBeNull()
    expect(pageFor('/vendedoresx')).toBe('other')
    expect(pageFor('/products')).toBeNull()
    expect(pageFor('/download-center')).toBeNull()
  })
})

describe('routeTemplateFor', () => {
  it('keeps the route shape and drops models, tokens and query strings', () => {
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

  it('skips the panel and redirects, and folds unknown paths into the splat route', () => {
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

describe('channelFor', () => {
  it('reads the referring site', () => {
    expect(visit('https://www.google.com/')).toBe('google')
    expect(visit('https://www.google.com.ar/')).toBe('google')
    expect(visit('https://duckduckgo.com/')).toBe('search')
    expect(visit('https://l.instagram.com/?u=x')).toBe('instagram')
    expect(visit('https://m.facebook.com/')).toBe('facebook')
    expect(visit('https://youtu.be/abc')).toBe('youtube')
    expect(visit('https://some-blog.com/post')).toBe('other')
  })

  it('treats no referrer, the site itself and bad referrers as direct', () => {
    expect(visit('')).toBe('direct')
    expect(visit('https://sanyi.com.ar/productos')).toBe('direct')
    expect(visit('not a url')).toBe('direct')
  })

  it('prefers a price-list link, then a utm_source tag', () => {
    expect(visit('https://www.google.com/', { pathname: '/lista/abc' })).toBe('price_list')
    expect(visit('', { search: '?utm_source=ig' })).toBe('instagram')
    expect(visit('', { search: '?utm_source=WhatsApp' })).toBe('whatsapp')
    expect(visit('', { search: '?utm_source=newsletter' })).toBe('other')
  })
})

describe('normalizeSearch', () => {
  it('trims, lowercases, drops one-letter searches, and truncates by Unicode code point', () => {
    expect(normalizeSearch('  Beam   260 ')).toBe('beam 260')
    expect(normalizeSearch('b')).toBeNull()
    const boundary = `${'a'.repeat(79)}💡z`
    expect(normalizeSearch(boundary)).toBe(`${'a'.repeat(79)}💡`)
  })
})

describe('summarizeMetrics', () => {
  it('sums visits and link-to-site views, and merges top and empty searches', () => {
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

describe('isAutomatedVisit', () => {
  it('lets phones and desktop browsers through', () => {
    expect(automated(phone)).toBe(false)
    expect(
      automated(
        'Mozilla/5.0 (Linux; Android 10; CUBOT_X30 Build/QP1A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe(false)
    expect(automated(phone, false, 'sanyi-web.vercel.app')).toBe(false)
  })

  it('skips crawlers, headless and driven browsers, and local dev servers', () => {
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

describe('periodDays', () => {
  const daily = [
    { day: '2026-12-02', views: 40, visitors: 25 },
    { day: '2026-12-04', views: 120, visitors: 69 },
  ]

  it('spans the whole period, so 7 and 30 days differ even with three days of data', () => {
    const week = periodDays({ daily, tracking_since: '2026-12-02' }, 7, '2026-12-04')
    const month = periodDays({ daily, tracking_since: '2026-12-02' }, 30, '2026-12-04')
    expect(week.rows).toHaveLength(7)
    expect(month.rows).toHaveLength(30)
    expect(week.rows[0].day).toBe('2026-11-28')
    expect(month.rows.at(-1)?.day).toBe('2026-12-04')
    expect(month.historyDays).toBe(3)
  })

  it('tells days before tracking apart from measured days without visits', () => {
    const { rows } = periodDays({ daily, tracking_since: '2026-12-02' }, 7, '2026-12-04')
    expect(rows.map((row) => row.measured)).toEqual([false, false, false, false, true, true, true])
    expect(rows[5]).toEqual({ day: '2026-12-03', views: 0, visitors: 0, measured: true })
  })

  it('counts the whole tracked history, not just the period', () => {
    const result = periodDays({ daily, tracking_since: '2026-10-01' }, 30, '2026-12-04')
    expect(result.historyDays).toBe(65)
    expect(result.rows.every((row) => row.measured)).toBe(true)
  })

  it('treats every day as measured when the report has no tracking_since', () => {
    const result = periodDays({ daily }, 7, '2026-12-04')
    expect(result.since).toBeNull()
    expect(result.historyDays).toBeNull()
    expect(result.rows.every((row) => row.measured)).toBe(true)
  })

  it('keeps a day the report returned from just before the period', () => {
    const { rows } = periodDays({ daily, tracking_since: '2026-12-02' }, 2, '2026-12-04')
    expect(rows.map((row) => row.day)).toEqual(['2026-12-02', '2026-12-03', '2026-12-04'])
  })

  it('reads today in Buenos Aires, not UTC', () => {
    expect(todayInBuenosAires(new Date('2026-12-05T01:30:00Z'))).toBe('2026-12-04')
  })
})

const report: SiteMetrics = {
  totals: {
    product_views: 0,
    price_item_views: 0,
    searches: 0,
    price_list_views: 0,
    whatsapp_clicks: 0,
    quote_adds: 0,
    page_views: 0,
    visits: 0,
    visitors: 0,
  },
  daily: [],
  pages: [],
  channels: [],
  top_categories: [],
  top_products: [],
  top_price_items: [],
  top_searches: [],
  empty_searches: [],
  links: [],
}

function fakeClient(
  response: { data?: unknown; error?: unknown } = { data: null, error: null },
  rpcImpl?: () => Promise<{ data?: unknown; error?: unknown }>,
) {
  const rpc = vi.fn(rpcImpl ?? (async () => response))
  const client: any = { rpc }
  return { client, rpc }
}

describe('createSupabaseSiteMetrics', () => {
  it('records an event with the session visitor, link and channel', async () => {
    const { client, rpc } = fakeClient()
    const store = createSupabaseSiteMetrics(
      client,
      createMemoryTrackingSession({ visitorId: 'visitor-1', priceLink: 'tok' }),
    )

    await store.track({ kind: 'page_view', page: 'home', channel: 'google' })

    expect(rpc).toHaveBeenCalledWith('track_site_event', {
      p_kind: 'page_view',
      p_source: 'site',
      p_product_id: null,
      p_item_id: null,
      p_query: null,
      p_results: null,
      p_session: 'visitor-1',
      p_token: 'tok',
      p_page: 'home',
      p_channel: 'google',
    })
  })

  it('drops events from automated browsers', async () => {
    const { client, rpc } = fakeClient()
    await createSupabaseSiteMetrics(client, createMemoryTrackingSession({ visitorId: null })).track(
      { kind: 'whatsapp_click' },
    )

    expect(rpc).not.toHaveBeenCalled()
  })

  it('normalizes searches and drops searches too short to be useful', async () => {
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

  it('never rejects when recording fails', async () => {
    const rpc = vi.fn(async () => {
      throw new Error('offline')
    })
    const client: any = { rpc }
    const store = createSupabaseSiteMetrics(client, createMemoryTrackingSession())

    await expect(store.track({ kind: 'whatsapp_click' })).resolves.toBeUndefined()
  })

  it('routes link attribution and visit starts through the session', () => {
    const { client } = fakeClient()
    const session = createMemoryTrackingSession()
    const store = createSupabaseSiteMetrics(client, session)

    store.rememberPriceLink('tok')
    expect(session.rememberedPriceLink()).toBe('tok')
    expect(store.startsVisit()).toBe(true)
    expect(store.startsVisit()).toBe(false)
  })

  it('loads the report for the requested window', async () => {
    const { client, rpc } = fakeClient({ data: report, error: null })

    expect(await createSupabaseSiteMetrics(client).load(7)).toBe(report)
    expect(rpc).toHaveBeenCalledWith('site_metrics', { p_days: 7 })
  })

  it('rejects a failed or malformed report', async () => {
    const failed = fakeClient({ data: null, error: { message: 'offline' } })
    await expect(createSupabaseSiteMetrics(failed.client).load(7)).rejects.toThrow(
      'No se pudieron cargar las métricas',
    )
    const malformed = fakeClient({ data: { daily: [] }, error: null })
    await expect(createSupabaseSiteMetrics(malformed.client).load(7)).rejects.toThrow(
      'No se pudieron cargar las métricas',
    )
  })

  it('loads per-link numbers for the requested window', async () => {
    const links = [
      {
        link_id: 'l1',
        opens: 2,
        visitors: 1,
        item_views: 3,
        product_views: 0,
        whatsapp_clicks: 1,
        last_seen: '2026-12-01T00:00:00Z',
      },
    ]
    const { client, rpc } = fakeClient({ data: links, error: null })

    expect(await createSupabaseSiteMetrics(client).loadLinks(30)).toEqual(links)
    expect(rpc).toHaveBeenCalledWith('price_list_link_metrics', { p_days: 30 })
  })

  it('rejects failed or malformed per-link numbers', async () => {
    const failed = fakeClient({ data: null, error: { message: 'offline' } })
    await expect(createSupabaseSiteMetrics(failed.client).loadLinks(30)).rejects.toThrow(
      'No se pudieron cargar las métricas',
    )
    const malformed = fakeClient({ data: [{}], error: null })
    await expect(createSupabaseSiteMetrics(malformed.client).loadLinks(30)).rejects.toThrow(
      'No se pudieron cargar las métricas',
    )
  })

  it('records a web-vital sample without the visitor id', async () => {
    const { client, rpc } = fakeClient()
    const store = createSupabaseSiteMetrics(
      client,
      createMemoryTrackingSession({ visitorId: 'visitor-1' }),
    )
    const sample = {
      metric: 'lcp' as const,
      value: 1800,
      route: '/producto/$model',
      release: 'abc1234',
      renderer: 'react-dom' as const,
      attribution: 'img#hero',
    }

    await store.recordWebVital(sample)

    expect(rpc).toHaveBeenCalledWith('record_web_vital', {
      p_metric: 'lcp',
      p_value: 1800,
      p_route: '/producto/$model',
      p_release: 'abc1234',
      p_renderer: 'react-dom',
      p_attribution: 'img#hero',
    })
  })

  it('drops web-vital samples from automated browsers and never rejects', async () => {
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

  it('loads the field p75 report and rejects a malformed one', async () => {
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

describe('summarizeWebVitals', () => {
  it('groups rows into one p75 row per route, release and renderer, using LCP as samples', () => {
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

  it('labels the top attribution per metric in metric order', () => {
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
