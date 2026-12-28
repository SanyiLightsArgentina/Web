import { isAutomatedUserAgent } from '@sanyi/core/metrics'
import { describe, expect, it } from 'bun:test'
import {
  aggregateWebVitals,
  bucketIndex,
  bucketUpper,
  buenosAiresDay,
  clampDays,
  summarizeWebVitals,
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

  it('summarizes SQL-summed groups exactly like aggregating the raw rows', () => {
    const raw = [
      {
        day: '2026-01-02',
        route: '/',
        release: 'abc',
        renderer: 'react-dom',
        metric: 'lcp',
        attribution: 'div#hero',
        samples: 4,
        buckets: [3, 1, 0, 0, ...new Array(13).fill(0)],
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
    ]
    const groups = [
      {
        route: '/',
        release: 'abc',
        renderer: 'react-dom',
        metric: 'lcp',
        samples: 8,
        buckets: [3, 1, 0, 4, ...new Array(13).fill(0)],
      },
    ]
    const attribution = [{ metric: 'lcp', attribution: 'div#hero', samples: 4 }]
    const report = summarizeWebVitals(groups, attribution, '2026-01-01')
    expect(report.rows).toEqual(aggregateWebVitals(raw).rows)
    expect(report).toEqual({ since: '2026-01-01', rows: report.rows, attribution })
  })

  it('ignores bucket slots past the metric bounds, as SQL groups carry all 17', () => {
    const buckets = new Array(17).fill(0)
    buckets[0] = 3
    buckets[1] = 1
    buckets[16] = 100
    const report = summarizeWebVitals(
      [{ route: '/', release: 'r', renderer: 'react-dom', metric: 'cls', samples: 4, buckets }],
      [],
      '2026-01-01',
    )
    expect(report.rows).toEqual([
      { route: '/', release: 'r', renderer: 'react-dom', metric: 'cls', samples: 4, p75: 0.01 },
    ])
  })

  it('reports an empty period as null since with no rows', () => {
    expect(summarizeWebVitals([], [], null)).toEqual({ since: null, rows: [], attribution: [] })
  })
})
