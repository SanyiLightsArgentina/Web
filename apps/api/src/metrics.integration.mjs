// The event reports in metrics-sql.js on a real local D1.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startWorker } from './local-worker.mjs'
import { aggregateWebVitals, summarizeWebVitals } from './metrics.js'
import { linkMetricsJson, siteMetricsJson, webVitalsJson } from './metrics-sql.js'

const SINCE = '2026-01-01T00:00:00.000Z'
const noon = '2026-01-01T12:00:00.000Z'
let mf
let db

const site = async () => JSON.parse(await siteMetricsJson(db, SINCE))
const links = async (owner) => JSON.parse(await linkMetricsJson(db, SINCE, owner))
const webVitalsReport = async (sinceDay) => {
  const parsed = JSON.parse(await webVitalsJson(db, sinceDay))
  return summarizeWebVitals(parsed.groups, parsed.attribution, parsed.since)
}
const vitalsBuckets = (entries, length = 17) => {
  const stored = new Array(length).fill(0)
  for (const [index, n] of entries) {
    stored[index] = n
  }
  return JSON.stringify(stored)
}

async function insert(table, rows) {
  for (const row of rows) {
    const names = Object.keys(row)
    await db
      .prepare(`INSERT INTO ${table} (${names.join()}) VALUES (${names.map(() => '?').join()})`)
      .bind(...Object.values(row))
      .run()
  }
}

before(async () => {
  ;({ mf, db } = await startWorker())
})
after(async () => {
  await mf?.dispose()
})

void test('event reports count visits, searches and rankings', async (t) => {
  await t.test('an empty database reports zeros, not nulls', async () => {
    const report = await site()
    assert.equal(report.totals.visitors, 0)
    assert.equal(report.tracking_since, null)
    assert.deepEqual([report.daily, report.top_products, report.links], [[], [], []])
    assert.deepEqual(await links(), [])
  })

  await insert('categories', [{ id: 10, name: 'Beams', created_at: noon }])
  await insert(
    'products',
    [1, 2].map((id) => ({
      id,
      model: `M${id}`,
      description: '',
      category_id: id === 1 ? 10 : null,
      created_at: noon,
      updated_at: noon,
    })),
  )
  await insert(
    'price_list_links',
    ['l1', 'l2'].map((id) => ({
      id,
      token: id,
      label: id,
      created_at: noon,
      created_by: id === 'l2' ? 'seller' : null,
    })),
  )
  await insert(
    'site_events',
    [
      { kind: 'page_view', page: 'home', channel: 'google', session_id: 's1' },
      { kind: 'page_view', page: 'catalog', session_id: 's1' },
      // Still January 1st in Buenos Aires.
      { kind: 'page_view', page: 'home', session_id: 's2', created_at: '2026-01-02T02:00:00.000Z' },
      { kind: 'product_view', product_id: 1, session_id: 's1' },
      { kind: 'product_view', product_id: 1, session_id: 's1', link_id: 'l1' },
      { kind: 'product_view', product_id: 99, session_id: 's9' },
      { kind: 'quote_add', product_id: 2, session_id: 's1' },
      { kind: 'search', query: 'beam', results: 3, session_id: 's1', link_id: 'l1' },
      { kind: 'search', query: 'beam', results: 0, session_id: 's2' },
      { kind: 'price_item_view', item_label: 'A', session_id: 's1', from_panel: 1, link_id: 'l1' },
      { kind: 'price_list_view', session_id: 's1', from_panel: 1, link_id: 'l1' },
      { kind: 'price_list_view', session_id: 's3', from_panel: 1, link_id: 'l2' },
      {
        kind: 'page_view',
        page: 'home',
        session_id: 'old',
        created_at: '2025-12-01T12:00:00.000Z',
      },
    ].map((event) => ({ created_at: noon, ...event })),
  )

  await t.test('totals and rankings, without panel activity', async () => {
    const report = await site()
    assert.deepEqual(report.totals, {
      product_views: 3,
      price_item_views: 0,
      searches: 2,
      price_list_views: 2,
      whatsapp_clicks: 0,
      quote_adds: 1,
      page_views: 3,
      visits: 1,
      visitors: 3,
    })
    assert.deepEqual(report.daily, [{ day: '2026-01-01', views: 3, visitors: 3 }])
    assert.equal(report.tracking_since, '2025-12-01')
    assert.deepEqual(report.top_products, [
      { label: 'M1', views: 2, quote_adds: 0 },
      { label: 'M2', views: 0, quote_adds: 1 },
    ])
    assert.deepEqual(report.top_categories, [{ label: 'Beams', views: 2 }])
    assert.deepEqual(report.top_price_items, [{ label: 'A', views: 1 }])
    assert.deepEqual(report.top_searches, [{ query: 'beam', count: 2, results: 0 }])
    assert.deepEqual(report.empty_searches, [{ query: 'beam', count: 1 }], 'only the empty ones')
    assert.deepEqual(report.pages, [
      { page: 'home', views: 2 },
      { page: 'catalog', views: 1 },
    ])
  })

  await t.test('links, scoped to the seller who made them', async () => {
    const [l1] = await links()
    assert.deepEqual(l1, {
      link_id: 'l1',
      opens: 1,
      visitors: 1,
      item_views: 1,
      product_views: 1,
      whatsapp_clicks: 0,
      last_seen: noon,
      top_items: [
        { label: 'A', source: 'lista', views: 1 },
        { label: 'M1', source: 'web', views: 1 },
      ],
      searches: [{ query: 'beam', count: 1 }],
    })
    assert.deepEqual(
      (await links('seller')).map((row) => row.link_id),
      ['l2'],
    )
  })
})

void test('web vitals groups are summed in SQL', async (t) => {
  await t.test('an empty table reports null since and no rows', async () => {
    assert.deepEqual(await webVitalsReport('2026-01-01'), {
      since: null,
      rows: [],
      attribution: [],
    })
  })

  const raw = [
    {
      day: '2026-01-02',
      route: '/',
      release: 'r1',
      renderer: 'react-dom',
      metric: 'lcp',
      attribution: 'div#hero',
      samples: 4,
      buckets: vitalsBuckets([
        [0, 3],
        [1, 1],
      ]),
    },
    {
      day: '2026-01-01',
      route: '/',
      release: 'r1',
      renderer: 'react-dom',
      metric: 'lcp',
      attribution: '',
      samples: 4,
      buckets: vitalsBuckets([[3, 4]]),
    },
    {
      day: '2026-01-03',
      route: '/productos',
      release: 'r1',
      renderer: 'react-dom',
      metric: 'lcp',
      attribution: 'div#hero',
      samples: 2,
      buckets: vitalsBuckets([[0, 2]]),
    },
    {
      day: '2026-01-03',
      route: '/',
      release: 'r1',
      renderer: 'react-dom',
      metric: 'cls',
      attribution: '',
      samples: 3,
      buckets: vitalsBuckets([[0, 3]], 12),
    },
    {
      day: '2025-12-01',
      route: '/',
      release: 'r1',
      renderer: 'react-dom',
      metric: 'lcp',
      attribution: '',
      samples: 99,
      buckets: vitalsBuckets([[0, 99]]),
    },
  ]
  await insert('web_vitals_daily', raw)

  await t.test('matches aggregating the raw rows, window excluded', async () => {
    const inWindow = raw.flatMap((row) =>
      row.day >= '2026-01-01' ? [{ ...row, buckets: JSON.parse(row.buckets) }] : [],
    )
    const expected = aggregateWebVitals(inWindow)
    const actual = await webVitalsReport('2026-01-01')
    assert.deepEqual(actual, expected)
    assert.deepEqual(actual.rows, [
      { route: '/', release: 'r1', renderer: 'react-dom', metric: 'cls', samples: 3, p75: 0.01 },
      { route: '/', release: 'r1', renderer: 'react-dom', metric: 'lcp', samples: 8, p75: 400 },
      {
        route: '/productos',
        release: 'r1',
        renderer: 'react-dom',
        metric: 'lcp',
        samples: 2,
        p75: 100,
      },
    ])
  })

  await t.test('attribution ranking caps at 20, ties broken by label', async () => {
    const extra = []
    for (let i = 1; i <= 23; i++) {
      extra.push({
        day: '2026-01-05',
        route: '/',
        release: 'r1',
        renderer: 'react-dom',
        metric: 'inp',
        attribution: `a${String(i).padStart(2, '0')}`,
        samples: i,
        buckets: vitalsBuckets([[0, i]]),
      })
    }
    extra.push(
      {
        day: '2026-01-05',
        route: '/',
        release: 'r1',
        renderer: 'react-dom',
        metric: 'inp',
        attribution: 'zz-b',
        samples: 24,
        buckets: vitalsBuckets([[0, 24]]),
      },
      {
        day: '2026-01-05',
        route: '/',
        release: 'r1',
        renderer: 'react-dom',
        metric: 'inp',
        attribution: 'zz-a',
        samples: 24,
        buckets: vitalsBuckets([[0, 24]]),
      },
    )
    await insert('web_vitals_daily', extra)
    const { attribution } = await webVitalsReport('2026-01-01')
    assert.equal(attribution.length, 20)
    assert.deepEqual(attribution.slice(0, 2), [
      { metric: 'inp', attribution: 'zz-a', samples: 24 },
      { metric: 'inp', attribution: 'zz-b', samples: 24 },
    ])
    assert.deepEqual(attribution.at(-1), { metric: 'inp', attribution: 'a06', samples: 6 })
  })
})
