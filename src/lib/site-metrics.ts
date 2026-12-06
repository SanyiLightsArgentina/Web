import type { SupabaseClient } from '@supabase/supabase-js'
import { isPanelPath } from './auth'

/** Where an event happened: the public site or a client's price list. */
export const SITE_EVENT_SOURCES = ['site', 'price_list'] as const
export type EventSource = (typeof SITE_EVENT_SOURCES)[number]

/** Event kinds accepted by track_site_event (price_list_view is recorded by get_price_list). */
export const TRACKED_EVENT_KINDS = [
  'page_view',
  'product_view',
  'price_item_view',
  'search',
  'whatsapp_click',
  'quote_add',
] as const
export const SITE_EVENT_KINDS = [...TRACKED_EVENT_KINDS, 'price_list_view'] as const

/** What the public site records. Price-list opens are recorded by get_price_list itself. */
export type SiteEvent = { source?: EventSource } & (
  | { kind: 'page_view'; page: SitePage; channel: Channel | null }
  | { kind: 'product_view'; productId: number }
  | { kind: 'quote_add'; productId: number }
  | { kind: 'price_item_view'; itemId: number }
  | { kind: 'search'; query: string; results: number }
  | { kind: 'whatsapp_click' }
)

interface Ranked {
  label: string
  views: number
}

/** The site's sections, as the panel groups them. Product pages count as one section. */
export const SITE_PAGES = [
  'home',
  'catalog',
  'product',
  'about',
  'videos',
  'support',
  'price_list',
  'other',
] as const
export type SitePage = (typeof SITE_PAGES)[number]

/** Where a visit came from, recorded on its first page only. */
export const CHANNELS = [
  'direct',
  'google',
  'search',
  'instagram',
  'facebook',
  'whatsapp',
  'youtube',
  'price_list',
  'other',
] as const
export type Channel = (typeof CHANNELS)[number]

const PAGES: Array<[RegExp, SitePage]> = [
  [/^\/$/, 'home'],
  [/^\/productos\/?$/, 'catalog'],
  [/^\/producto\//, 'product'],
  [/^\/about\/?$/, 'about'],
  [/^\/videos\/?$/, 'videos'],
  [/^\/soporte\/?$/, 'support'],
  [/^\/lista\//, 'price_list'],
]

/** Old paths that only redirect: the page they land on is the one counted. */
const REDIRECTS = /^\/(products|download-center)\/?$/

/** The section a path belongs to; null for pages that are not measured (the admin, redirects). */
export function pageFor(pathname: string): SitePage | null {
  if (isPanelPath(pathname) || REDIRECTS.test(pathname)) {
    return null
  }
  return PAGES.find(([pattern]) => pattern.test(pathname))?.[1] ?? 'other'
}

/**
 * Route templates: what a visitor opened without the identifying part of the URL.
 * A model or price-list token never leaves the browser; unknown paths collapse to
 * the splat route so they cannot become a free-form text field in the metrics.
 */
const ROUTE_TEMPLATES: Array<[RegExp, string]> = [
  [/^\/$/, '/'],
  [/^\/productos\/?$/, '/productos'],
  [/^\/producto\/[^/]+\/?$/, '/producto/$model'],
  [/^\/lista\/[^/]+\/?$/, '/lista/$token'],
  [/^\/about\/?$/, '/about'],
  [/^\/videos\/?$/, '/videos'],
  [/^\/soporte\/?$/, '/soporte'],
]

/** Where the splat route (`/$`) renders: a path that matches no known template. */
export const UNKNOWN_ROUTE_TEMPLATE = '/$'

/**
 * The template a pathname belongs to; null for the panel and redirects, which are
 * not measured. Query strings and hashes are ignored, so only the shape is sent.
 */
export function routeTemplateFor(pathname: string): string | null {
  const path = pathname.split(/[?#]/, 1)[0] || '/'
  if (isPanelPath(path) || REDIRECTS.test(path)) {
    return null
  }
  return ROUTE_TEMPLATES.find(([pattern]) => pattern.test(path))?.[1] ?? UNKNOWN_ROUTE_TEMPLATE
}

const CHANNEL_PATTERNS: Array<[RegExp, Channel]> = [
  [/(^|\.)google\./, 'google'],
  [/(^|\.)(bing\.com|duckduckgo\.com|yahoo\.|ecosia\.org)/, 'search'],
  [/(^|\.)(instagram\.com|l\.instagram\.com)$/, 'instagram'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|m\.facebook\.com)$/, 'facebook'],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, 'whatsapp'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
]

/**
 * Where a visit came from: a price-list link, a utm_source tag, or the referring site.
 * Messaging apps usually send no referrer, so those visits read as direct.
 */
export function channelFor({
  pathname,
  search,
  referrer,
  origin,
}: {
  pathname: string
  search: string
  referrer: string
  origin: string
}): Channel {
  if (pathname.startsWith('/lista/')) {
    return 'price_list'
  }
  const tag = new URLSearchParams(search).get('utm_source')?.toLowerCase()
  if (tag) {
    const tagged = (['google', 'instagram', 'facebook', 'whatsapp', 'youtube'] as const).find(
      (channel) => tag.includes(channel),
    )
    return (
      tagged ??
      (tag === 'ig' ? 'instagram' : tag === 'fb' ? 'facebook' : tag === 'wa' ? 'whatsapp' : 'other')
    )
  }
  if (!referrer) {
    return 'direct'
  }
  let host: string
  try {
    const url = new URL(referrer)
    if (url.origin === origin) {
      return 'direct'
    }
    host = url.hostname.replace(/^www\./, '')
  } catch {
    return 'direct'
  }
  return CHANNEL_PATTERNS.find(([pattern]) => pattern.test(host))?.[1] ?? 'other'
}

export interface SiteMetrics {
  totals: {
    product_views: number
    price_item_views: number
    searches: number
    price_list_views: number
    whatsapp_clicks: number
    quote_adds: number
    page_views: number
    visits: number
    visitors: number
  }
  daily: Array<{ day: string; views: number; visitors: number }>
  /** First day anything was recorded (YYYY-MM-DD, Buenos Aires), whatever the period. */
  tracking_since?: string | null
  pages: Array<{ page: SitePage; views: number }>
  channels: Array<{ channel: Channel; visits: number }>
  top_categories: Array<Ranked>
  top_products: Array<Ranked & { quote_adds: number }>
  top_price_items: Array<Ranked>
  top_searches: Array<{ query: string; count: number; results: number | null }>
  empty_searches: Array<{ query: string; count: number }>
  links: Array<LinkMetrics>
}

/** What one client did through their price-list link. */
export interface LinkMetrics {
  link_id: string
  opens: number
  visitors: number
  item_views: number
  product_views: number
  whatsapp_clicks: number
  last_seen: string
  top_items?: Array<{ label: string; source: 'lista' | 'web'; views: number }>
  searches?: Array<{ query: string; count: number }>
}

export interface SiteMetricsStore {
  track(event: SiteEvent): Promise<void>
  load(days: number): Promise<SiteMetrics>
  /** Per-link numbers: every link for admins, only their own for sellers. */
  loadLinks(days: number): Promise<Array<LinkMetrics>>
  /** Remembers which price-list link brought this visit, so later activity is credited to it. */
  rememberPriceLink(token: string): void
  /** True once per browser tab session: the first page of a visit, which carries its channel. */
  startsVisit(): boolean
  /** Adds one field web-vital sample to its daily rollup; never rejects. */
  recordWebVital(sample: WebVitalSample): Promise<void>
  /** p75 per route template, release and renderer for the panel. */
  loadWebVitals(days: number): Promise<WebVitalsReport>
}

/** The metrics kept in the daily rollup. `nav` is cached navigation to visible content. */
export const WEB_VITAL_METRICS = ['lcp', 'inp', 'cls', 'ttfb', 'nav'] as const
export type WebVitalMetric = (typeof WEB_VITAL_METRICS)[number]

export const WEB_VITAL_RENDERERS = ['react-dom', 'redact'] as const
export type WebVitalRenderer = (typeof WEB_VITAL_RENDERERS)[number]

/** One measurement, already stripped of URLs, tokens and personal data by the reporter. */
export interface WebVitalSample {
  metric: WebVitalMetric
  value: number
  /** Template such as `/producto/$model`, never a real model or token. */
  route: string
  /** Commit SHA from the build, or 'dev'. */
  release: string
  renderer: WebVitalRenderer
  /** Coarse element label (tag#id / tag.class) or ''. */
  attribution: string
}

/** A p75 cell of the report: one metric for one route, release and renderer. */
export interface WebVitalRow {
  route: string
  release: string
  renderer: WebVitalRenderer
  metric: WebVitalMetric
  samples: number
  /** Upper bound of the bucket that contains the 75th percentile. */
  p75: number
}

/** Frequent element labels, so the panel can point at the slow element without showing the URL. */
export interface WebVitalAttribution {
  metric: WebVitalMetric
  attribution: string
  samples: number
}

export interface WebVitalsReport {
  /** First day with samples in the requested period, or null. */
  since: string | null
  rows: Array<WebVitalRow>
  attribution: Array<WebVitalAttribution>
}

/**
 * The browser state tracking depends on: who is visiting, whether they are counted, and
 * which price-list link and page opened this tab. Injected so tracking is testable without
 * browser globals.
 */
export interface TrackingSession {
  /** The visitor id to send with events: '' when storage is unavailable, null when not counted. */
  countedVisitorId(): string | null
  rememberedPriceLink(): string | null
  rememberPriceLink(token: string): void
  startsVisit(): boolean
}

const VISITOR_KEY = 'sanyi_visitor'
const PRICE_LINK_KEY = 'sanyi_price_link'
const VISIT_KEY = 'sanyi_visit'

function safely<T>(read: () => T, fallback: T): T {
  try {
    return read()
  } catch {
    return fallback
  }
}

/** A random, anonymous id per browser, so the panel can count distinct visitors. */
export function visitorId(): string {
  return safely(() => {
    let id = localStorage.getItem(VISITOR_KEY)
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem(VISITOR_KEY, id)
    }
    return id
  }, '')
}

/** User agents of crawlers and headless or test browsers; mirrors is_automated_request in SQL. */
const AUTOMATED_AGENT =
  /compatible;[^)]*(bot|crawl|spider)|[a-z]bot\/|crawl|spider|slurp|\+https?:\/\/|headless|lighthouse|pagespeed|playwright|puppeteer|selenium|webdriver|phantomjs|cypress/i

const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0)$/

/**
 * Crawlers, test and agent browsers (Playwright, Puppeteer, Selenium set navigator.webdriver),
 * and a local dev server are not visitors.
 */
export function isAutomatedVisit({
  userAgent,
  webdriver,
  hostname,
}: {
  userAgent: string
  webdriver: boolean
  hostname: string
}): boolean {
  return webdriver || AUTOMATED_AGENT.test(userAgent) || LOCAL_HOST.test(hostname)
}

function isAutomatedBrowser(): boolean {
  return safely(
    () =>
      isAutomatedVisit({
        userAgent: navigator.userAgent,
        webdriver: navigator.webdriver === true,
        hostname: window.location.hostname,
      }),
    false,
  )
}

/**
 * Panel users are not filtered here. While signed in, the database keeps only what they do
 * through a client link, marked as panel activity: it counts for that link, not in the site metrics.
 */
function isCounted(): boolean {
  return !isAutomatedBrowser()
}

/**
 * Whether this browser is a real visit: not a crawler, a test browser or localhost.
 * Shared with field web-vitals so both use the same automated-visit rules.
 */
export function isCountedVisit(): boolean {
  return isCounted()
}

/** The production TrackingSession: this browser's localStorage, sessionStorage and navigator. */
export const browserTrackingSession: TrackingSession = {
  countedVisitorId: () => (isCounted() ? visitorId() : null),
  rememberedPriceLink: () => safely(() => sessionStorage.getItem(PRICE_LINK_KEY), null),
  rememberPriceLink: (token) =>
    safely(() => sessionStorage.setItem(PRICE_LINK_KEY, token), undefined),
  startsVisit: () =>
    safely(() => {
      if (sessionStorage.getItem(VISIT_KEY)) {
        return false
      }
      sessionStorage.setItem(VISIT_KEY, '1')
      return true
    }, false),
}

/**
 * A TrackingSession with no browser globals, for tests. `visitorId: null` models an
 * automated browser.
 */
export function createMemoryTrackingSession({
  visitorId: id = 'test-visitor',
  priceLink = null,
  firstPage = true,
}: {
  visitorId?: string | null
  priceLink?: string | null
  firstPage?: boolean
} = {}): TrackingSession {
  let link = priceLink
  let first = firstPage
  return {
    countedVisitorId: () => id,
    rememberedPriceLink: () => link,
    rememberPriceLink: (token) => {
      link = token
    },
    startsVisit: () => {
      const wasFirst = first
      first = false
      return wasFirst
    },
  }
}

export const MAX_QUERY_LENGTH = 80

/** Derived totals and merged search ranking shown on the admin metrics board. */
export function summarizeMetrics(data: SiteMetrics) {
  const toSite = data.links.reduce((sum, link) => sum + link.product_views, 0)
  const visits = data.channels.reduce((sum, row) => sum + row.visits, 0)
  const empty = new Set(data.empty_searches.map((row) => row.query))
  const seen = new Set(data.top_searches.map((row) => row.query))
  const searched = [
    ...data.top_searches.map((row) => ({
      label: row.query,
      value: row.count,
      alert: row.results === 0 || empty.has(row.query),
    })),
    ...data.empty_searches
      .filter((row) => !seen.has(row.query))
      .map((row) => ({ label: row.query, value: row.count, alert: true })),
  ]
    .sort((a, b) => b.value - a.value)
    .slice(0, 8)
  return { toSite, visits, searched }
}

export const VITAL_LABELS: Record<WebVitalMetric, string> = {
  lcp: 'LCP',
  inp: 'INP',
  cls: 'CLS',
  ttfb: 'TTFB',
  nav: 'Navegación',
}
export const VITAL_ORDER: Array<WebVitalMetric> = ['lcp', 'inp', 'cls', 'ttfb', 'nav']

export interface VitalGroup {
  route: string
  release: string
  renderer: string
  samples: number
  values: Partial<Record<WebVitalMetric, number>>
}

/** One row per route template, release and renderer, with a p75 per metric. */
export function summarizeWebVitals(data: WebVitalsReport): Array<VitalGroup> {
  const groups = new Map<string, VitalGroup>()
  for (const row of data.rows) {
    const key = `${row.route}\u0000${row.release}\u0000${row.renderer}`
    const group = groups.get(key) ?? {
      route: row.route,
      release: row.release,
      renderer: row.renderer,
      samples: 0,
      values: {},
    }
    group.values[row.metric] = row.p75
    // LCP is reported once per page load, so it is the page sample count.
    if (row.metric === 'lcp') {
      group.samples = row.samples
    } else {
      group.samples = Math.max(group.samples, row.samples)
    }
    groups.set(key, group)
  }
  return [...groups.values()].sort(
    (a, b) =>
      a.route.localeCompare(b.route) ||
      a.release.localeCompare(b.release) ||
      a.renderer.localeCompare(b.renderer),
  )
}

/** The most frequent slow element per metric, for the panel's one-line summary. */
export function topAttribution(data: WebVitalsReport): string {
  const labels = new Map<WebVitalMetric, string>()
  for (const row of data.attribution) {
    if (!labels.has(row.metric)) {
      labels.set(row.metric, row.attribution)
    }
  }
  return VITAL_ORDER.flatMap((metric) => {
    const label = labels.get(metric)
    return label ? [`${VITAL_LABELS[metric]} ${label}`] : []
  }).join(' · ')
}

export interface MetricsDay {
  day: string
  views: number
  visitors: number
  /** False for days before tracking began: no data, not zero visits. */
  measured: boolean
}

/** A report's days laid over the whole period, and how much of it was measured. */
export interface Period {
  rows: Array<MetricsDay>
  /** First tracked day, or null when the report does not say. */
  since: string | null
  /** Days tracked so far, today included; null when the report does not say. */
  historyDays: number | null
}

const DAY_MS = 86_400_000
const toTime = (day: string) => Date.parse(`${day}T00:00:00Z`)
const toDay = (time: number) => new Date(time).toISOString().slice(0, 10)

/** Today in Buenos Aires, the time zone the report groups days by. */
export function todayInBuenosAires(now = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
}

/**
 * Every day of the period, so 7, 30 and 90 days each span their own length: days without
 * events read as zero, and days before tracking began are marked as not measured.
 */
export function periodDays(
  data: Pick<SiteMetrics, 'daily' | 'tracking_since'>,
  days: number,
  today: string,
): Period {
  const byDay = new Map(data.daily.map((row) => [row.day, row]))
  const end = toTime(today)
  const first = data.daily[0] ? toTime(data.daily[0].day) : end
  const start = Math.min(end - (days - 1) * DAY_MS, first)
  const since = data.tracking_since ?? null
  const rows: Array<MetricsDay> = []
  for (let time = start; time <= end; time += DAY_MS) {
    const day = toDay(time)
    const row = byDay.get(day)
    rows.push({
      day,
      views: row?.views ?? 0,
      visitors: row?.visitors ?? 0,
      measured: since === null || day >= since,
    })
  }
  return { rows, since, historyDays: since === null ? null : (end - toTime(since)) / DAY_MS + 1 }
}

/** The search worth recording: trimmed, lowercase, at least two characters; otherwise null. */
export function normalizeSearch(query: string): string | null {
  const chars = Array.from(query.trim().toLowerCase().replaceAll(/\s+/g, ' '))
  const text = chars.slice(0, MAX_QUERY_LENGTH).join('')
  return chars.length >= 2 ? text : null
}

function isSiteMetrics(value: unknown): value is SiteMetrics {
  return typeof value === 'object' && value !== null && 'totals' in value && 'daily' in value
}

function isLinkMetricsList(value: unknown): value is Array<LinkMetrics> {
  return (
    Array.isArray(value) &&
    value.every(
      (entry: unknown) => typeof entry === 'object' && entry !== null && 'link_id' in entry,
    )
  )
}

function isWebVitalsReport(value: unknown): value is WebVitalsReport {
  return (
    typeof value === 'object' &&
    value !== null &&
    'rows' in value &&
    Array.isArray(value.rows) &&
    'attribution' in value &&
    Array.isArray(value.attribution)
  )
}

export function createSupabaseSiteMetrics(
  client: SupabaseClient,
  session: TrackingSession = browserTrackingSession,
): SiteMetricsStore {
  return {
    async track(event) {
      const visitor = session.countedVisitorId()
      if (visitor === null) {
        return
      }
      const query = event.kind === 'search' ? normalizeSearch(event.query) : null
      if (event.kind === 'search' && !query) {
        return
      }
      // Tracking must never break a page: failures are dropped.
      await client
        .rpc('track_site_event', {
          p_kind: event.kind,
          p_source: event.source ?? 'site',
          p_product_id: 'productId' in event ? event.productId : null,
          p_item_id: 'itemId' in event ? event.itemId : null,
          p_query: query,
          p_results: event.kind === 'search' ? event.results : null,
          p_session: visitor || null,
          p_token: session.rememberedPriceLink(),
          p_page: event.kind === 'page_view' ? event.page : null,
          p_channel: event.kind === 'page_view' ? event.channel : null,
        })
        .then(
          () => undefined,
          () => undefined,
        )
    },

    async load(days) {
      const response = await client.rpc('site_metrics', { p_days: days })
      const raw: unknown = response.data
      if (response.error || !isSiteMetrics(raw)) {
        throw new Error('No se pudieron cargar las métricas')
      }
      return raw
    },

    async loadLinks(days) {
      const response = await client.rpc('price_list_link_metrics', { p_days: days })
      const raw: unknown = response.data
      if (response.error || !isLinkMetricsList(raw)) {
        throw new Error('No se pudieron cargar las métricas')
      }
      return raw
    },

    rememberPriceLink(token) {
      session.rememberPriceLink(token)
    },

    startsVisit() {
      return session.startsVisit()
    },

    async recordWebVital(sample) {
      if (session.countedVisitorId() === null) {
        return
      }
      // Aggregated server-side: one RPC updates one daily bucket row, never one row per event.
      await client
        .rpc('record_web_vital', {
          p_metric: sample.metric,
          p_value: sample.value,
          p_route: sample.route,
          p_release: sample.release,
          p_renderer: sample.renderer,
          p_attribution: sample.attribution,
        })
        .then(
          () => undefined,
          () => undefined,
        )
    },

    async loadWebVitals(days) {
      const response = await client.rpc('web_vitals_metrics', { p_days: days })
      const raw: unknown = response.data
      if (response.error || !isWebVitalsReport(raw)) {
        throw new Error('No se pudieron cargar las métricas')
      }
      return raw
    },
  }
}
