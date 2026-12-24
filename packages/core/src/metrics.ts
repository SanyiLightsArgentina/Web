/** Where an event happened: the public site or a client's price list. */
export const SITE_EVENT_SOURCES = ['site', 'price_list'] as const
export type EventSource = (typeof SITE_EVENT_SOURCES)[number]

/** Event kinds the tracking endpoint accepts (reading a price list records price_list_view). */
export const TRACKED_EVENT_KINDS = [
  'page_view',
  'product_view',
  'price_item_view',
  'search',
  'whatsapp_click',
  'quote_add',
] as const
export const SITE_EVENT_KINDS = [...TRACKED_EVENT_KINDS, 'price_list_view'] as const

/** What the public site records. Reading a price list records its own visit. */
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
interface WebVitalRow {
  route: string
  release: string
  renderer: WebVitalRenderer
  metric: WebVitalMetric
  samples: number
  /** Upper bound of the bucket that contains the 75th percentile. */
  p75: number
}

/** Frequent element labels, so the panel can point at the slow element without showing the URL. */
interface WebVitalAttribution {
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

/** A route template such as `/producto/$model`, the only shape a sample may name. */
export const ROUTE_TEMPLATE = /^\/(?:[a-z0-9-]+|\$[a-z]*)(?:\/(?:[a-z0-9-]+|\$[a-z]*))*$|^\/$/

/** User agents of crawlers, headless or test browsers, and scripts. */
const AUTOMATED_USER_AGENT =
  /^$|compatible;[^)]*(bot|crawl|spider)|[a-z]bot\/|crawl|spider|slurp|\+https?:\/\/|headless|lighthouse|pagespeed|playwright|puppeteer|selenium|webdriver|phantomjs|cypress|^(curl|wget|python|node|undici|axios|go-http-client|java|okhttp|bun|deno|postman|insomnia)([/ ]|$)/i

export function isAutomatedUserAgent(userAgent: string | null | undefined): boolean {
  return AUTOMATED_USER_AGENT.test(userAgent ?? '')
}

export const MAX_QUERY_LENGTH = 80

/** The search worth recording: trimmed, lowercase, at least two characters; otherwise null. */
export function normalizeSearch(query: string): string | null {
  const chars = Array.from(query.trim().toLowerCase().replaceAll(/\s+/g, ' '))
  const text = chars.slice(0, MAX_QUERY_LENGTH).join('')
  return chars.length >= 2 ? text : null
}

export function isSiteMetrics(value: unknown): value is SiteMetrics {
  return typeof value === 'object' && value !== null && 'totals' in value && 'daily' in value
}

export function isLinkMetricsList(value: unknown): value is Array<LinkMetrics> {
  return (
    Array.isArray(value) &&
    value.every(
      (entry: unknown) => typeof entry === 'object' && entry !== null && 'link_id' in entry,
    )
  )
}

export function isWebVitalsReport(value: unknown): value is WebVitalsReport {
  return (
    typeof value === 'object' &&
    value !== null &&
    'rows' in value &&
    Array.isArray(value.rows) &&
    'attribution' in value &&
    Array.isArray(value.attribution)
  )
}
