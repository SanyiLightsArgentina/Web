// Metrics aggregation (#103): the site_metrics / price_list_link_metrics /
// web_vitals_metrics RPCs recomputed from D1 rows, with the same shapes the
// panel already consumes. Tracking filters mirror track_site_event and
// record_web_vital (bot user agents, hourly/day caps live in api.js).

export const AUTOMATED_USER_AGENT =
  /^$|compatible;[^)]*(bot|crawl|spider)|[a-z]bot\/|crawl|spider|slurp|\+https?:\/\/|headless|lighthouse|pagespeed|playwright|puppeteer|selenium|webdriver|phantomjs|cypress|^(curl|wget|python|node|undici|axios|go-http-client|java|okhttp|bun|deno|postman|insomnia)([/ ]|$)/i

export function isAutomatedUserAgent(userAgent) {
  return AUTOMATED_USER_AGENT.test(userAgent ?? '')
}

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

// Argentina has been UTC-3 all year since 2009. Metrics call this once per
// event, and Intl formatting alone would spend the 10 ms Workers Free allows.
const BUENOS_AIRES_OFFSET_MS = 3 * 3_600_000

/** The Buenos Aires calendar day (YYYY-MM-DD) an instant falls on. */
export function buenosAiresDay(instant) {
  return new Date(new Date(instant).getTime() - BUENOS_AIRES_OFFSET_MS).toISOString().slice(0, 10)
}

export function clampDays(days) {
  const value = Number(days)
  return Math.min(365, Math.max(1, Number.isFinite(value) ? Math.floor(value) : 30))
}

function countWhere(rows, predicate) {
  let count = 0
  for (const row of rows) {
    if (predicate(row)) {
      count++
    }
  }
  return count
}

function groupCount(rows, keyOf) {
  const groups = new Map()
  for (const row of rows) {
    const key = keyOf(row)
    if (key === null || key === undefined) {
      continue
    }
    groups.set(key, (groups.get(key) ?? 0) + 1)
  }
  return groups
}

/**
 * The `site_metrics` RPC over in-memory rows. `events` spans the requested
 * period; `allEvents` (optional) only supplies tracking_since. Product rows
 * carry {id, model, category_id}; category rows carry {id, name}.
 */
export function aggregateSiteMetrics(
  events,
  { products = [], categories = [], links = [], trackingSince = null } = {},
) {
  const period = events
  const visitors = new Set(
    period
      .filter((e) => !e.from_panel)
      .map((e) => e.session_id)
      .filter(Boolean),
  )
  const productById = new Map(products.map((p) => [p.id, p]))
  const categoryById = new Map(categories.map((c) => [c.id, c]))

  const dailyMap = new Map()
  for (const event of period) {
    if (event.from_panel) {
      continue
    }
    const day = buenosAiresDay(event.created_at)
    const entry = dailyMap.get(day) ?? { day, views: 0, sessions: new Set() }
    if (event.kind === 'page_view') {
      entry.views++
    }
    if (event.session_id) {
      entry.sessions.add(event.session_id)
    }
    dailyMap.set(day, entry)
  }
  const publicEvents = period.filter((e) => !e.from_panel)

  const productViews = groupCount(
    publicEvents.filter((e) => e.kind === 'product_view'),
    (e) => e.product_id,
  )
  const quoteAdds = groupCount(
    publicEvents.filter((e) => e.kind === 'quote_add'),
    (e) => e.product_id,
  )
  const topProducts = [...productViews.entries()]
    .flatMap(([id, views]) =>
      productById.has(id)
        ? [{ label: productById.get(id).model, views, quote_adds: quoteAdds.get(id) ?? 0 }]
        : [],
    )
    .sort((a, b) => b.views - a.views || b.quote_adds - a.quote_adds)
    .slice(0, 15)

  const categoryViews = groupCount(
    publicEvents.filter((e) => e.kind === 'product_view'),
    (e) => {
      const product = productById.get(e.product_id)
      return product?.category_id ?? null
    },
  )
  const topCategories = [...categoryViews.entries()]
    .flatMap(([id, views]) =>
      categoryById.has(id) ? [{ label: categoryById.get(id).name, views }] : [],
    )
    .sort((a, b) => b.views - a.views)
    .slice(0, 10)

  const itemViews = groupCount(
    period.filter((e) => e.kind === 'price_item_view'),
    (e) => e.item_label,
  )
  const topPriceItems = [...itemViews.entries()]
    .map(([label, views]) => ({ label, views }))
    .sort((a, b) => b.views - a.views)
    .slice(0, 15)

  const searchGroups = new Map()
  for (const event of publicEvents) {
    if (event.kind !== 'search') {
      continue
    }
    const group = searchGroups.get(event.query) ?? { query: event.query, count: 0, results: null }
    group.count++
    if (event.results !== null && event.results !== undefined) {
      group.results =
        group.results === null ? event.results : Math.min(group.results, event.results)
    }
    searchGroups.set(event.query, group)
  }
  const searches = [...searchGroups.values()]

  const pageViews = groupCount(
    publicEvents.filter((e) => e.kind === 'page_view'),
    (e) => e.page,
  )
  const channelVisits = groupCount(
    publicEvents.filter((e) => e.kind === 'page_view' && e.channel),
    (e) => e.channel,
  )

  return {
    totals: {
      product_views: countWhere(publicEvents, (e) => e.kind === 'product_view'),
      price_item_views: countWhere(publicEvents, (e) => e.kind === 'price_item_view'),
      searches: countWhere(publicEvents, (e) => e.kind === 'search'),
      price_list_views: countWhere(period, (e) => e.kind === 'price_list_view'),
      whatsapp_clicks: countWhere(publicEvents, (e) => e.kind === 'whatsapp_click'),
      quote_adds: countWhere(publicEvents, (e) => e.kind === 'quote_add'),
      page_views: countWhere(publicEvents, (e) => e.kind === 'page_view'),
      visits: countWhere(publicEvents, (e) => e.kind === 'page_view' && e.channel),
      visitors: visitors.size,
    },
    daily: [...dailyMap.values()]
      .map((entry) => ({ day: entry.day, views: entry.views, visitors: entry.sessions.size }))
      .sort((a, b) => a.day.localeCompare(b.day)),
    tracking_since: trackingSince,
    pages: [...pageViews.entries()]
      .map(([page, views]) => ({ page, views }))
      .sort((a, b) => b.views - a.views),
    channels: [...channelVisits.entries()]
      .map(([channel, visits]) => ({ channel, visits }))
      .sort((a, b) => b.visits - a.visits),
    top_categories: topCategories,
    top_products: topProducts,
    top_price_items: topPriceItems,
    top_searches: searches
      .map((s) => ({ query: s.query, count: s.count, results: s.results }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 15),
    empty_searches: searches
      .flatMap((s) => (s.results === 0 ? [{ query: s.query, count: s.count }] : []))
      .sort((a, b) => b.count - a.count)
      .slice(0, 15),
    links,
  }
}

/**
 * The `price_list_link_metrics` RPC. `visibleLinkIds` scopes sellers to
 * their own links; pass null for admins (every link with events).
 */
export function aggregateLinkMetrics(events, { products = [], visibleLinkIds = null } = {}) {
  const productById = new Map(products.map((p) => [p.id, p]))
  const scoped = events.filter(
    (e) => e.link_id && (visibleLinkIds === null || visibleLinkIds.has(e.link_id)),
  )
  const byLink = new Map()
  for (const event of scoped) {
    const entry = byLink.get(event.link_id) ?? {
      link_id: event.link_id,
      opens: 0,
      sessions: new Set(),
      item_views: 0,
      product_views: 0,
      whatsapp_clicks: 0,
      last_seen: null,
      itemLabels: new Map(),
      searches: new Map(),
    }
    if (event.kind === 'price_list_view') {
      entry.opens++
    }
    if (event.session_id) {
      entry.sessions.add(event.session_id)
    }
    if (event.kind === 'price_item_view') {
      entry.item_views++
      if (event.item_label) {
        const key = `lista:${event.item_label}`
        const item = entry.itemLabels.get(key) ?? {
          label: event.item_label,
          source: 'lista',
          views: 0,
        }
        item.views++
        entry.itemLabels.set(key, item)
      }
    }
    if (event.kind === 'product_view') {
      entry.product_views++
      const product = productById.get(event.product_id)
      if (product) {
        const key = `web:${product.model}`
        const item = entry.itemLabels.get(key) ?? { label: product.model, source: 'web', views: 0 }
        item.views++
        entry.itemLabels.set(key, item)
      }
    }
    if (event.kind === 'whatsapp_click') {
      entry.whatsapp_clicks++
    }
    if (!entry.last_seen || event.created_at > entry.last_seen) {
      entry.last_seen = event.created_at
    }
    if (event.kind === 'search' && event.query) {
      entry.searches.set(event.query, (entry.searches.get(event.query) ?? 0) + 1)
    }
    byLink.set(event.link_id, entry)
  }
  return [...byLink.values()]
    .map((entry) => ({
      link_id: entry.link_id,
      opens: entry.opens,
      visitors: entry.sessions.size,
      item_views: entry.item_views,
      product_views: entry.product_views,
      whatsapp_clicks: entry.whatsapp_clicks,
      last_seen: entry.last_seen,
      top_items: [...entry.itemLabels.values()].sort((a, b) => b.views - a.views).slice(0, 8),
      searches: [...entry.searches.entries()]
        .map(([query, count]) => ({ query, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
    }))
    .sort((a, b) => b.opens - a.opens)
}

/** The `web_vitals_metrics` RPC over daily bucket rows already scoped to the period. */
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
      let running = 0
      let p75 = bucketUpper(cell.metric, cell.buckets.length)
      for (let i = 0; i < cell.buckets.length; i++) {
        running += cell.buckets[i]
        if (running >= cell.samples * 0.75) {
          p75 = bucketUpper(cell.metric, i + 1)
          break
        }
      }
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
