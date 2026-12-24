import { isAutomatedUserAgent } from '@sanyi/core/metrics'
import type {
  Channel,
  LinkMetrics,
  SiteEvent,
  SiteMetrics,
  SitePage,
  WebVitalMetric,
  WebVitalSample,
  WebVitalsReport,
} from '@sanyi/core/metrics'
import { isPanelPath } from './auth'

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
const UNKNOWN_ROUTE_TEMPLATE = '/$'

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
function visitorId(): string {
  return safely(() => {
    let id = localStorage.getItem(VISITOR_KEY)
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem(VISITOR_KEY, id)
    }
    return id
  }, '')
}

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
  return webdriver || isAutomatedUserAgent(userAgent) || LOCAL_HOST.test(hostname)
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

interface VitalGroup {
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
interface Period {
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
