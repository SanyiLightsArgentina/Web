import type { SupabaseClient } from '@supabase/supabase-js'

/** Where an event happened: the public site or a client's price list. */
export type EventSource = 'site' | 'price_list'

/** What the public site records. Price-list opens are recorded by get_price_list itself. */
export type SiteEvent = { source?: EventSource } & (
  | { kind: 'page_view'; page: SitePage; channel: Channel | null }
  | { kind: 'product_view'; productId: number }
  | { kind: 'quote_add'; productId: number }
  | { kind: 'price_item_view'; itemId: number }
  | { kind: 'search'; query: string; results: number }
  | { kind: 'whatsapp_click' }
)

interface Ranked { label: string; views: number }

/** The site's sections, as the panel groups them. Product pages count as one section. */
export type SitePage = 'home' | 'catalog' | 'product' | 'about' | 'videos' | 'support' | 'price_list' | 'other'

/** Where a visit came from, recorded on its first page only. */
export type Channel = 'direct' | 'google' | 'search' | 'instagram' | 'facebook' | 'whatsapp' | 'youtube' | 'price_list' | 'other'

const PAGES: [RegExp, SitePage][] = [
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
  if (pathname.startsWith('/admin') || REDIRECTS.test(pathname)) return null
  return PAGES.find(([pattern]) => pattern.test(pathname))?.[1] ?? 'other'
}

const CHANNELS: [RegExp, Channel][] = [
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
export function channelFor({ pathname, search, referrer, origin }: { pathname: string; search: string; referrer: string; origin: string }): Channel {
  if (pathname.startsWith('/lista/')) return 'price_list'
  const tag = new URLSearchParams(search).get('utm_source')?.toLowerCase()
  if (tag) {
    const tagged = (['google', 'instagram', 'facebook', 'whatsapp', 'youtube'] as const).find(channel => tag.includes(channel))
    return tagged ?? (tag === 'ig' ? 'instagram' : tag === 'fb' ? 'facebook' : tag === 'wa' ? 'whatsapp' : 'other')
  }
  if (!referrer) return 'direct'
  let host: string
  try {
    const url = new URL(referrer)
    if (url.origin === origin) return 'direct'
    host = url.hostname.replace(/^www\./, '')
  } catch {
    return 'direct'
  }
  return CHANNELS.find(([pattern]) => pattern.test(host))?.[1] ?? 'other'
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
  daily: { day: string; views: number; visitors: number }[]
  pages: { page: SitePage; views: number }[]
  channels: { channel: Channel; visits: number }[]
  top_categories: Ranked[]
  top_products: (Ranked & { quote_adds: number })[]
  top_price_items: (Ranked & { model: string })[]
  top_searches: { query: string; count: number; results: number | null }[]
  empty_searches: { query: string; count: number }[]
  links: {
    link_id: string
    opens: number
    visitors: number
    item_views: number
    product_views: number
    whatsapp_clicks: number
    last_seen: string
    top_items?: { label: string; source: 'lista' | 'web'; views: number }[]
    searches?: { query: string; count: number }[]
  }[]
}

export interface SiteMetricsStore {
  track(event: SiteEvent): Promise<void>
  load(days: number): Promise<SiteMetrics>
}

const VISITOR_KEY = 'sanyi_visitor'
const OPT_OUT_KEY = 'sanyi_no_track'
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

/** Admins browsing their own site should not count as visitors. */
export function setTrackingOptOut(optOut: boolean): void {
  safely(() => optOut ? localStorage.setItem(OPT_OUT_KEY, '1') : localStorage.removeItem(OPT_OUT_KEY), undefined)
}

export function isTrackingOptedOut(): boolean {
  return safely(() => localStorage.getItem(OPT_OUT_KEY) === '1', false)
}

/** Remembers which price-list link brought this visit, so later activity is credited to it. */
export function rememberPriceLink(token: string): void {
  safely(() => sessionStorage.setItem(PRICE_LINK_KEY, token), undefined)
}

export function rememberedPriceLink(): string | null {
  return safely(() => sessionStorage.getItem(PRICE_LINK_KEY), null)
}

/** True once per browser tab session: the first page of a visit, which carries its channel. */
export function startsVisit(): boolean {
  return safely(() => {
    if (sessionStorage.getItem(VISIT_KEY)) return false
    sessionStorage.setItem(VISIT_KEY, '1')
    return true
  }, false)
}

const MAX_QUERY_LENGTH = 80

/** The search worth recording: trimmed, lowercase, at least two characters; otherwise null. */
export function normalizeSearch(query: string): string | null {
  const text = query.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, MAX_QUERY_LENGTH)
  return text.length >= 2 ? text : null
}

export function createSupabaseSiteMetrics(client: SupabaseClient): SiteMetricsStore {
  return {
    async track(event) {
      if (isTrackingOptedOut()) return
      const query = event.kind === 'search' ? normalizeSearch(event.query) : null
      if (event.kind === 'search' && !query) return
      // Tracking must never break a page: failures are dropped.
      await client.rpc('track_site_event', {
        p_kind: event.kind,
        p_source: event.source ?? 'site',
        p_product_id: 'productId' in event ? event.productId : null,
        p_item_id: 'itemId' in event ? event.itemId : null,
        p_query: query,
        p_results: event.kind === 'search' ? event.results : null,
        p_session: visitorId() || null,
        p_token: rememberedPriceLink(),
        p_page: event.kind === 'page_view' ? event.page : null,
        p_channel: event.kind === 'page_view' ? event.channel : null,
      }).then(() => undefined, () => undefined)
    },

    async load(days) {
      const { data, error } = await client.rpc('site_metrics', { p_days: days })
      if (error || !data) throw new Error('No se pudieron cargar las métricas')
      return data as SiteMetrics
    },
  }
}
