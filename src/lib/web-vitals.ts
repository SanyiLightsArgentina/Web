import { useEffect } from 'react'
import { useRouter } from '@tanstack/react-router'
import { onCLS, onINP, onLCP, onTTFB } from 'web-vitals/attribution'
import { useBackend } from '@/hooks/use-backend'
import { browserTrackingSession, routeTemplateFor } from '@/lib/site-metrics'
import type {
  SiteMetricsStore,
  TrackingSession,
  WebVitalMetric,
  WebVitalRenderer,
  WebVitalSample,
} from '@/lib/site-metrics'

/** One in ten page loads is measured; the rollup keeps the sample count. */
export const WEB_VITALS_SAMPLE_RATE = 0.1

const NAV_START_MARK = 'sanyi:navigation-start'
const NAV_VISIBLE_MARK = 'sanyi:navigation-visible'
const NAV_MEASURE = 'sanyi:navigation-visible-duration'

function metricName(name: string): WebVitalMetric | undefined {
  switch (name) {
    case 'LCP':
      return 'lcp'
    case 'INP':
      return 'inp'
    case 'CLS':
      return 'cls'
    case 'TTFB':
      return 'ttfb'
    default:
      return undefined
  }
}

/** A release is a commit SHA; anything else is labelled 'dev'. */
export function releaseFrom(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : ''
  return /^[A-Za-z0-9._-]{1,40}$/.test(text) ? text : 'dev'
}

/** The build switch from #34: React DOM unless the build says Redact. */
export function rendererFrom(value: unknown): WebVitalRenderer {
  return value === 'redact' ? 'redact' : 'react-dom'
}

export const WEB_VITALS_RELEASE = releaseFrom(import.meta.env?.VITE_RELEASE)
export const WEB_VITALS_RENDERER = rendererFrom(import.meta.env?.VITE_RENDERER)

/** True for the sampled page loads, so tests can pin the random draw. */
export function shouldSample(random: number = Math.random()): boolean {
  return random < WEB_VITALS_SAMPLE_RATE
}

function isElementNode(node: Node | null): node is Element {
  return node !== null && node.nodeType === 1 && 'tagName' in node
}

/**
 * A coarse, stable element label: tag, then a safe id or class. User content,
 * tokens, URLs and free text never leave the page; selectors from web-vitals are
 * replaced by this through `generateTarget`.
 */
export function elementLabel(element: Node | null): string {
  if (!isElementNode(element)) {
    return ''
  }
  const tag =
    (element.tagName || 'element').toLowerCase().replaceAll(/[^a-z0-9-]/g, '') || 'element'
  const id = element.getAttribute('id')
  if (id && /^[a-z][a-z0-9_-]{0,30}$/i.test(id)) {
    return `${tag}#${id}`.slice(0, 60)
  }
  const className = (element.getAttribute('class') ?? '')
    .split(/\s+/)
    .find((name) => /^[a-z][a-z0-9_-]{0,30}$/i.test(name))
  return className ? `${tag}.${className}`.slice(0, 60) : tag
}

/** The element label web-vitals should use instead of its own selector. */
export function generateTarget(node: Node | null): string {
  return elementLabel(node)
}

function safeAttribution(value: string | undefined): string {
  return (value ?? '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9#._-]/g, '')
    .slice(0, 80)
}

/**
 * The part of a web-vitals report the reporter reads; real metrics fit it.
 * `navigationEntry` is only there so TTFB attribution shares a key with this shape.
 */
export interface ReportableVital {
  name: string
  value: number
  navigationId?: number
  navigationType?: string
  navigationURL?: string
  attribution?: {
    target?: string
    interactionTarget?: string
    largestShiftTarget?: string
    navigationEntry?: unknown
  }
}

export interface WebVitalsReporterOptions {
  sink: Pick<SiteMetricsStore, 'recordWebVital'>
  /** Template of the page load, used by page-level metrics when there is no soft navigation. */
  initialRoute: string | null
  release?: string
  renderer?: WebVitalRenderer
}

function routeForMetric(metric: ReportableVital, initialRoute: string | null): string | null {
  if (metric.navigationType !== 'soft-navigation' || !metric.navigationURL) {
    return initialRoute
  }
  try {
    return routeTemplateFor(new URL(metric.navigationURL, 'http://localhost').pathname)
  } catch {
    return null
  }
}

function attributionFor(metric: ReportableVital): string {
  switch (metric.name) {
    case 'LCP':
      return safeAttribution(metric.attribution?.target)
    case 'INP':
      return safeAttribution(metric.attribution?.interactionTarget)
    case 'CLS':
      return safeAttribution(metric.attribution?.largestShiftTarget)
    default:
      return ''
  }
}

/**
 * Turns metric reports into samples. Each metric instance (one per page load, or
 * per soft navigation in browsers that support them) is recorded once, so a
 * repeated visibility callback cannot count the same value twice.
 */
export function createWebVitalsReporter({
  sink,
  initialRoute,
  release = WEB_VITALS_RELEASE,
  renderer = WEB_VITALS_RENDERER,
}: WebVitalsReporterOptions): (metric: ReportableVital) => void {
  const recorded = new Set<string>()
  return (metric) => {
    const name = metricName(metric.name)
    if (!name || !Number.isFinite(metric.value) || metric.value < 0) {
      return
    }
    const key = `${metric.name}:${metric.navigationId ?? 'load'}`
    if (recorded.has(key)) {
      return
    }
    recorded.add(key)
    const route = routeForMetric(metric, initialRoute)
    if (!route) {
      return
    }
    const sample: WebVitalSample = {
      metric: name,
      value: metric.value,
      route,
      release,
      renderer,
      attribution: attributionFor(metric),
    }
    void sink.recordWebVital(sample)
  }
}

/** The router surface field measurement needs, so tests can supply a small stub. */
export interface RouterNavigationEvent {
  pathChanged: boolean
  toLocation?: { pathname: string }
}

export interface WebVitalsRouter {
  state: {
    resolvedLocation?: { pathname: string }
    location: { pathname: string }
  }
  subscribe(
    eventType: 'onBeforeNavigate' | 'onRendered',
    listener: (event: RouterNavigationEvent) => void,
  ): () => void
}

export interface InstallWebVitalsOptions {
  sink: Pick<SiteMetricsStore, 'recordWebVital'>
  router: WebVitalsRouter
  release?: string
  renderer?: WebVitalRenderer
  random?: () => number
  /** Who is visiting; a memory session models an automated browser with `visitorId: null`. */
  session?: Pick<TrackingSession, 'countedVisitorId'>
  /** The metric observers; injected so the install lifecycle is testable. */
  observers?: WebVitalsObservers
  now?: () => number
  frame?: (callback: () => void) => void
}

export interface WebVitalsObserverOptions {
  reportSoftNavs: true
  generateTarget: (node: Node | null) => string
}

export type WebVitalsObserver = (
  report: (metric: ReportableVital) => void,
  options: WebVitalsObserverOptions,
) => void

export interface WebVitalsObservers {
  onLCP: WebVitalsObserver
  onINP: WebVitalsObserver
  onCLS: WebVitalsObserver
  onTTFB: WebVitalsObserver
}

const browserObservers: WebVitalsObservers = { onLCP, onINP, onCLS, onTTFB }

const nowMs = () => (typeof performance === 'undefined' ? Date.now() : performance.now())

const nextFrame = (callback: () => void) => {
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(callback)
  } else {
    callback()
  }
}

/**
 * Starts field measurement for one mounted root and returns its disposer: call it
 * on unmount so a re-mount starts from a clean slate. It skips automated, local
 * and unsampled page loads before registering any observer.
 */
export function installWebVitals({
  sink,
  router,
  release = WEB_VITALS_RELEASE,
  renderer = WEB_VITALS_RENDERER,
  random = Math.random,
  session = browserTrackingSession,
  observers = browserObservers,
  now = nowMs,
  frame = nextFrame,
}: InstallWebVitalsOptions): () => void {
  if (!shouldSample(random()) || session.countedVisitorId() === null) {
    return () => {}
  }

  const initialPath = router.state.resolvedLocation?.pathname ?? router.state.location.pathname
  const reporter = createWebVitalsReporter({
    sink,
    initialRoute: routeTemplateFor(initialPath),
    release,
    renderer,
  })
  let active = true
  const report = (metric: ReportableVital) => {
    if (active) {
      reporter(metric)
    }
  }
  const options: WebVitalsObserverOptions = { reportSoftNavs: true, generateTarget }
  observers.onLCP(report, options)
  observers.onINP(report, options)
  observers.onCLS(report, options)
  observers.onTTFB(report, options)

  // Cached client navigation: router start → paint after the destination rendered.
  let navigationStart: number | null = null
  const unsubscribeBefore = router.subscribe('onBeforeNavigate', (event) => {
    if (!event.pathChanged) {
      navigationStart = null
      return
    }
    if (typeof performance !== 'undefined') {
      performance.clearMarks(NAV_START_MARK)
      performance.mark(NAV_START_MARK)
    }
    navigationStart = now()
  })
  const unsubscribeRendered = router.subscribe('onRendered', (event) => {
    const start = navigationStart
    if (start === null || !event.pathChanged) {
      return
    }
    navigationStart = null
    const route = routeTemplateFor(event.toLocation?.pathname ?? '')
    if (!route) {
      return
    }
    const finish = () => {
      if (typeof performance !== 'undefined') {
        performance.mark(NAV_VISIBLE_MARK)
        performance.measure(NAV_MEASURE, NAV_START_MARK, NAV_VISIBLE_MARK)
        performance.clearMarks(NAV_START_MARK)
        performance.clearMarks(NAV_VISIBLE_MARK)
        performance.clearMeasures(NAV_MEASURE)
      }
      const value = now() - start
      if (Number.isFinite(value) && value >= 0) {
        void sink.recordWebVital({
          metric: 'nav',
          value,
          route,
          release,
          renderer,
          attribution: '',
        })
      }
    }
    frame(() => frame(finish))
  })
  return () => {
    active = false
    navigationStart = null
    unsubscribeBefore()
    unsubscribeRendered()
  }
}

/** Field measurement for the root component; safe under React DOM and Redact. */
export function useWebVitals(): void {
  const router = useRouter()
  const metrics = useBackend().metrics
  useEffect(() => installWebVitals({ sink: metrics, router }), [metrics, router])
}
