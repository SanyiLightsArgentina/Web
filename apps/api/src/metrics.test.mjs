import { describe, expect, it } from 'bun:test'
import {
  aggregateLinkMetrics,
  aggregateSiteMetrics,
  aggregateWebVitals,
  bucketIndex,
  bucketUpper,
  buenosAiresDay,
  clampDays,
  isAutomatedUserAgent,
} from './metrics.js'

describe('tracking filters (#103)', () => {
  it('drops bots, crawlers, headless browsers and scripted clients', () => {
    for (const ua of [
      '',
      'Googlebot/2.1',
      'Mozilla/5.0 (compatible; PaloAlto crawler/1.0)',
      'Mozilla/5.0 HeadlessChrome/120',
      'Lighthouse',
      'Playwright',
      'curl/8.0',
      'undici',
      'okhttp/4.9',
      'Bun/1.0',
    ]) {
      expect(isAutomatedUserAgent(ua)).toBe(true)
    }
    expect(
      isAutomatedUserAgent(
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
      ),
    ).toBe(false)
    expect(isAutomatedUserAgent(undefined)).toBe(true)
  })

  it('maps samples to histogram buckets like the SQL rollup', () => {
    expect(bucketIndex('lcp', 50)).toBe(1)
    expect(bucketIndex('lcp', 100)).toBe(1)
    expect(bucketIndex('lcp', 101)).toBe(2)
    expect(bucketIndex('lcp', 999_999)).toBe(17)
    expect(bucketIndex('cls', 0.005)).toBe(1)
    expect(bucketIndex('cls', 0.02)).toBe(2)
    expect(bucketIndex('cls', 99)).toBe(12)
    expect(bucketUpper('lcp', 1)).toBe(100)
    expect(bucketUpper('cls', 12)).toBe(5)
  })

  it('buckets Buenos Aires days and clamps periods like the RPCs', () => {
    // 2026-01-02 01:30 UTC is still 2026-01-01 in Buenos Aires (UTC-3).
    expect(buenosAiresDay(new Date('2026-01-02T01:30:00Z'))).toBe('2026-01-01')
    expect(buenosAiresDay(new Date('2026-01-02T04:30:00Z'))).toBe('2026-01-02')
    expect(clampDays(0)).toBe(1)
    expect(clampDays(9999)).toBe(365)
    expect(clampDays(undefined)).toBe(30)
    expect(clampDays('7')).toBe(7)
  })
})

const at = (day, hour = 12) => `2026-01-${day}T${String(hour).padStart(2, '0')}:00:00.000Z`

describe('site metrics aggregation (#103)', () => {
  const products = [
    { id: 1, model: 'M1', category_id: 10 },
    { id: 2, model: 'M2', category_id: null },
  ]
  const categories = [{ id: 10, name: 'Beams' }]
  const events = [
    {
      kind: 'page_view',
      page: 'home',
      channel: 'google',
      session_id: 's1',
      from_panel: false,
      created_at: at('01'),
    },
    {
      kind: 'page_view',
      page: 'catalog',
      channel: null,
      session_id: 's1',
      from_panel: false,
      created_at: at('01'),
    },
    {
      kind: 'page_view',
      page: 'home',
      channel: 'direct',
      session_id: 's2',
      from_panel: false,
      created_at: at('02', 2),
    },
    {
      kind: 'product_view',
      product_id: 1,
      session_id: 's1',
      from_panel: false,
      created_at: at('01'),
    },
    {
      kind: 'product_view',
      product_id: 1,
      session_id: 's1',
      from_panel: false,
      created_at: at('01'),
    },
    {
      kind: 'product_view',
      product_id: 99,
      session_id: 's9',
      from_panel: false,
      created_at: at('01'),
    },
    { kind: 'quote_add', product_id: 1, session_id: 's1', from_panel: false, created_at: at('01') },
    {
      kind: 'price_item_view',
      item_label: 'Item A',
      session_id: 's1',
      from_panel: true,
      created_at: at('01'),
    },
    {
      kind: 'search',
      query: 'beam',
      results: 3,
      session_id: 's1',
      from_panel: false,
      created_at: at('01'),
    },
    {
      kind: 'search',
      query: 'beam',
      results: 0,
      session_id: 's2',
      from_panel: false,
      created_at: at('01'),
    },
    { kind: 'price_list_view', session_id: 's1', from_panel: true, created_at: at('01') },
  ]

  it('matches the RPC totals and rankings, including panel exclusions', () => {
    const report = aggregateSiteMetrics(events, {
      products,
      categories,
      trackingSince: '2026-01-01',
    })
    expect(report.totals).toEqual({
      product_views: 3,
      price_item_views: 0,
      searches: 2,
      price_list_views: 1,
      whatsapp_clicks: 0,
      quote_adds: 1,
      page_views: 3,
      visits: 2,
      visitors: 3,
    })
    expect(report.daily).toEqual([{ day: '2026-01-01', views: 3, visitors: 3 }])
    expect(report.top_products).toEqual([{ label: 'M1', views: 2, quote_adds: 1 }])
    expect(report.top_categories).toEqual([{ label: 'Beams', views: 2 }])
    // top_price_items has no from_panel filter in the RPC.
    expect(report.top_price_items).toEqual([{ label: 'Item A', views: 1 }])
    expect(report.top_searches).toEqual([{ query: 'beam', count: 2, results: 0 }])
    expect(report.empty_searches).toEqual([{ query: 'beam', count: 2 }])
    expect(report.pages).toEqual([
      { page: 'home', views: 2 },
      { page: 'catalog', views: 1 },
    ])
    expect(report.tracking_since).toBe('2026-01-01')
  })
})

describe('link metrics aggregation (#103)', () => {
  const products = [{ id: 1, model: 'M1' }]
  const events = [
    {
      kind: 'price_list_view',
      link_id: 'l1',
      session_id: 's1',
      created_at: '2026-01-01T12:00:00.000Z',
    },
    {
      kind: 'price_list_view',
      link_id: 'l1',
      session_id: 's2',
      created_at: '2026-01-02T12:00:00.000Z',
    },
    {
      kind: 'price_item_view',
      link_id: 'l1',
      item_label: 'Item A',
      session_id: 's1',
      created_at: '2026-01-01T12:00:00.000Z',
    },
    {
      kind: 'product_view',
      link_id: 'l1',
      product_id: 1,
      session_id: 's1',
      created_at: '2026-01-01T12:00:00.000Z',
    },
    {
      kind: 'search',
      link_id: 'l1',
      query: 'beam',
      count: 1,
      session_id: 's1',
      created_at: '2026-01-01T12:00:00.000Z',
    },
    {
      kind: 'price_list_view',
      link_id: 'l2',
      session_id: 's3',
      created_at: '2026-01-01T12:00:00.000Z',
    },
  ]

  it('attributes opens, items and searches per link, scoped to visible links', () => {
    const [l1] = aggregateLinkMetrics(events, { products })
    expect(l1).toMatchObject({
      link_id: 'l1',
      opens: 2,
      visitors: 2,
      item_views: 1,
      product_views: 1,
      last_seen: '2026-01-02T12:00:00.000Z',
    })
    expect(l1.top_items).toEqual([
      { label: 'Item A', source: 'lista', views: 1 },
      { label: 'M1', source: 'web', views: 1 },
    ])
    expect(l1.searches).toEqual([{ query: 'beam', count: 1 }])

    const own = aggregateLinkMetrics(events, { products, visibleLinkIds: new Set(['l2']) })
    expect(own.map((row) => row.link_id)).toEqual(['l2'])
  })
})

describe('web vitals p75 (#103)', () => {
  it('returns the bucket upper bound crossing 75% of samples', () => {
    const buckets = new Array(17).fill(0)
    buckets[0] = 3
    buckets[1] = 1
    const report = aggregateWebVitals([
      {
        day: '2026-01-02',
        route: '/',
        release: 'abc',
        renderer: 'react-dom',
        metric: 'lcp',
        attribution: 'div#hero',
        samples: 4,
        buckets,
      },
      {
        day: '2026-01-01',
        route: '/',
        release: 'abc',
        renderer: 'react-dom',
        metric: 'lcp',
        attribution: '',
        samples: 4,
        buckets: [0, 0, 0, 4, ...new Array(13).fill(0)],
      },
    ])
    expect(report.since).toBe('2026-01-01')
    expect(report.rows).toEqual([
      { route: '/', release: 'abc', renderer: 'react-dom', metric: 'lcp', samples: 8, p75: 400 },
    ])
    expect(report.attribution).toEqual([{ metric: 'lcp', attribution: 'div#hero', samples: 4 }])
  })
})
