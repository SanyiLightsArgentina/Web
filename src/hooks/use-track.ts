import { useCallback, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocation } from '@tanstack/react-router'
import { useBackend } from '@/hooks/use-backend'
import { useQuoteList } from '@/hooks/use-quote-list'
import { linkMetricsQueryOptions, siteMetricsQueryOptions } from '@/lib/query-options'
import { channelFor, normalizeSearch, pageFor } from '@/lib/site-metrics'
import type { EventSource, SiteEvent } from '@/lib/site-metrics'

/** Records a site event without waiting for it; tracking never blocks or breaks a page. */
export function useTrack(): (event: SiteEvent) => void {
  const metrics = useBackend().metrics
  return useCallback(
    (event: SiteEvent) => {
      void metrics.track(event)
    },
    [metrics],
  )
}

export const SEARCH_SETTLE_MS = 1500

/** Records a search once the visitor stops typing, so "beam" is recorded, not "b", "be", "bea". */
export function useTrackSearch(query: string, results: number, source: EventSource = 'site'): void {
  const track = useTrack()
  const settled = normalizeSearch(query)
  useEffect(() => {
    if (!settled) {
      return
    }
    const timer = setTimeout(
      () => track({ kind: 'search', query: settled, results, source }),
      SEARCH_SETTLE_MS,
    )
    return () => clearTimeout(timer)
  }, [settled, results, source, track])
}

/** The quote list toggle, recording each addition. */
export function useQuoteToggle() {
  const { has, toggle } = useQuoteList()
  const track = useTrack()
  return {
    has,
    toggle: (product: { id?: number; model: string }) => {
      if (!has(product.model) && product.id !== undefined) {
        track({ kind: 'quote_add', productId: product.id })
      }
      toggle(product.model)
    },
  }
}

/** Records each page the visitor opens; the visit's first page also records where they came from. */
export function useTrackPageViews(): void {
  const { pathname } = useLocation()
  const metrics = useBackend().metrics
  const track = useTrack()
  useEffect(() => {
    const page = pageFor(pathname)
    if (!page) {
      return
    }
    const channel = metrics.startsVisit()
      ? channelFor({
          pathname,
          search: window.location.search,
          referrer: document.referrer,
          origin: window.location.origin,
        })
      : null
    track({ kind: 'page_view', page, channel })
    // Only a change of page counts, not a change of filters on the same page.
  }, [pathname, track, metrics])
}

/** Admin metrics report for the given day window. */
export function useSiteMetrics(days: number) {
  const backend = useBackend()
  return useQuery(siteMetricsQueryOptions(backend, days))
}

/** Per-link numbers for the panel: every link for admins, only their own for sellers. */
export function useLinkMetrics(days: number) {
  const backend = useBackend()
  return useQuery(linkMetricsQueryOptions(backend, days))
}

/** Field p75 per route template and release for the admin Metrics tab. */
export function useWebVitalMetrics(days: number) {
  const metrics = useBackend().metrics
  return useQuery({
    queryKey: ['web-vitals', days],
    queryFn: () => metrics.loadWebVitals(days),
    staleTime: 60_000,
  })
}
