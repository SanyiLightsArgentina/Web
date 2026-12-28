// Web vitals: the daily histogram and the p75 report over it. The event reports
// live in metrics-sql.js.

const DURATION_BUCKETS = [
  100, 200, 300, 400, 500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 8000, 10_000, 30_000,
  60_000,
]
const CLS_BUCKETS = [0.01, 0.025, 0.05, 0.075, 0.1, 0.15, 0.2, 0.25, 0.5, 1, 2, 5]

export const bucketUpperBounds = (metric) => (metric === 'cls' ? CLS_BUCKETS : DURATION_BUCKETS)

/** 1-based histogram bucket for a sample value; the last bucket catches everything above it. */
export function bucketIndex(metric, value) {
  const bounds = bucketUpperBounds(metric)
  const found = bounds.findIndex((upper) => value <= upper)
  return found === -1 ? bounds.length : found + 1
}

export function bucketUpper(metric, bucket) {
  return bucketUpperBounds(metric)[bucket - 1]
}

// Argentina has been UTC-3 all year since 2009.
const BUENOS_AIRES_OFFSET_MS = 3 * 3_600_000

/** The Buenos Aires calendar day (YYYY-MM-DD) an instant falls on. */
export function buenosAiresDay(instant) {
  return new Date(new Date(instant).getTime() - BUENOS_AIRES_OFFSET_MS).toISOString().slice(0, 10)
}

export function clampDays(days) {
  const value = Number(days)
  return Math.min(365, Math.max(1, Number.isFinite(value) ? Math.floor(value) : 30))
}

function p75Of(metric, buckets, samples) {
  let running = 0
  let p75 = bucketUpper(metric, buckets.length)
  for (let i = 0; i < buckets.length; i++) {
    running += buckets[i]
    if (running >= samples * 0.75) {
      p75 = bucketUpper(metric, i + 1)
      break
    }
  }
  return p75
}

/** The p75 report over daily bucket rows already scoped to the period. */
export function aggregateWebVitals(rows) {
  const cells = new Map()
  const attribution = new Map()
  let since = null
  for (const row of rows) {
    if (since === null || row.day < since) {
      since = row.day
    }
    const key = `${row.route}\n${row.release}\n${row.renderer}\n${row.metric}`
    const cell = cells.get(key) ?? {
      route: row.route,
      release: row.release,
      renderer: row.renderer,
      metric: row.metric,
      buckets: new Array(bucketUpperBounds(row.metric).length).fill(0),
      samples: 0,
    }
    const buckets = Array.isArray(row.buckets) ? row.buckets : JSON.parse(row.buckets)
    buckets.forEach((n, index) => {
      cell.buckets[index] = (cell.buckets[index] ?? 0) + n
    })
    cell.samples += row.samples
    cells.set(key, cell)
    if (row.attribution) {
      const akey = `${row.metric}\n${row.attribution}`
      attribution.set(akey, (attribution.get(akey) ?? 0) + row.samples)
    }
  }
  const reportRows = [...cells.values()]
    .map((cell) => {
      const p75 = p75Of(cell.metric, cell.buckets, cell.samples)
      return {
        route: cell.route,
        release: cell.release,
        renderer: cell.renderer,
        metric: cell.metric,
        samples: cell.samples,
        p75,
      }
    })
    .sort(
      (a, b) =>
        a.route.localeCompare(b.route) ||
        a.release.localeCompare(b.release) ||
        a.renderer.localeCompare(b.renderer) ||
        a.metric.localeCompare(b.metric),
    )
  return {
    since,
    rows: reportRows,
    attribution: [...attribution.entries()]
      .map(([key, samples]) => {
        const [metric, label] = key.split('\n')
        return { metric, attribution: label, samples }
      })
      .sort((a, b) => b.samples - a.samples)
      .slice(0, 20),
  }
}

/**
 * The same report over groups already summed in SQL: one row per
 * route/release/renderer/metric with summed buckets, plus the attribution
 * ranking and the first day in the period, also from SQL.
 */
export function summarizeWebVitals(groups, attribution, since) {
  const rows = groups
    .map((cell) => {
      const parsed = Array.isArray(cell.buckets) ? cell.buckets : JSON.parse(cell.buckets)
      const buckets = parsed.slice(0, bucketUpperBounds(cell.metric).length)
      return {
        route: cell.route,
        release: cell.release,
        renderer: cell.renderer,
        metric: cell.metric,
        samples: cell.samples,
        p75: p75Of(cell.metric, buckets, cell.samples),
      }
    })
    .sort(
      (a, b) =>
        a.route.localeCompare(b.route) ||
        a.release.localeCompare(b.release) ||
        a.renderer.localeCompare(b.renderer) ||
        a.metric.localeCompare(b.metric),
    )
  return { since: since ?? null, rows, attribution }
}
