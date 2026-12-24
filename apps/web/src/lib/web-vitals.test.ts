import { describe, expect, it, vi } from 'bun:test'
import type { WebVitalSample } from '@sanyi/core/metrics'
import { createMemoryTrackingSession } from './site-metrics'
import { createWebVitalsReporter, elementLabel, installWebVitals, releaseFrom } from './web-vitals'
import type {
  ReportableVital,
  RouterNavigationEvent,
  WebVitalsObserver,
  WebVitalsObserverOptions,
  WebVitalsObservers,
  WebVitalsRouter,
} from './web-vitals'

function sink() {
  const recordWebVital = vi.fn(async (_sample: WebVitalSample) => {})
  return { recordWebVital }
}

function stubObservers() {
  const reports: Array<{
    report: (metric: ReportableVital) => void
    options: WebVitalsObserverOptions
  }> = []
  const observer: WebVitalsObserver = (report, options) => {
    reports.push({ report, options })
  }
  const observers = {
    onLCP: observer,
    onINP: observer,
    onCLS: observer,
    onTTFB: observer,
  } satisfies WebVitalsObservers
  return { observers, reports }
}

interface RouterStub extends WebVitalsRouter {
  emit(eventType: 'onBeforeNavigate' | 'onRendered', event: RouterNavigationEvent): void
  listening(): number
}

function stubRouter(pathname = '/productos'): RouterStub {
  const listeners = new Map<string, (event: RouterNavigationEvent) => void>()
  return {
    state: { resolvedLocation: { pathname }, location: { pathname } },
    subscribe(eventType, listener) {
      listeners.set(eventType, listener)
      return () => listeners.delete(eventType)
    },
    emit(eventType, event) {
      listeners.get(eventType)?.(event)
    },
    listening: () => listeners.size,
  }
}

describe('Tagging field metrics with a release version', () => {
  it('keeps valid commit SHAs and falls back to "dev" for unusual release strings', () => {
    expect(releaseFrom('a19b531')).toBe('a19b531')
    expect(releaseFrom('6634afce3a499150b8c1ff5932698d829d5ade9b')).toBe(
      '6634afce3a499150b8c1ff5932698d829d5ade9b',
    )
    expect(releaseFrom('')).toBe('dev')
    expect(releaseFrom(undefined)).toBe('dev')
    expect(releaseFrom('feature/web-vitals')).toBe('dev')
    expect(releaseFrom('x'.repeat(41))).toBe('dev')
  })
})

describe('Identifying slow page elements without leaking text', () => {
  it('labels elements by tag and safe identifier without capturing free text', () => {
    const button = document.createElement('button')
    button.id = 'add-to-cart'
    expect(elementLabel(button)).toBe('button#add-to-cart')

    const card = document.createElement('div')
    card.className = 'grid gap-4'
    expect(elementLabel(card)).toBe('div.grid')

    const freeText = document.createElement('p')
    freeText.id = 'Cliente Pérez 12345678'
    expect(elementLabel(freeText)).toBe('p')

    expect(elementLabel(null)).toBe('')
  })
})

describe('Recording field Web Vitals', () => {
  it('records LCP, INP, CLS, and TTFB tagged with route template, release, renderer, and element', () => {
    const target = sink()
    const report = createWebVitalsReporter({
      sink: target,
      initialRoute: '/producto/$model',
      release: 'abc1234',
      renderer: 'react-dom',
    })

    report({
      name: 'LCP',
      value: 1800,
      navigationId: 1,
      attribution: { target: 'img#hero' },
    })
    report({
      name: 'INP',
      value: 120,
      navigationId: 1,
      attribution: { interactionTarget: 'button.cta' },
    })
    report({
      name: 'CLS',
      value: 0.05,
      navigationId: 1,
      attribution: { largestShiftTarget: 'div.grid' },
    })
    report({ name: 'TTFB', value: 400, navigationId: 1 })

    expect(target.recordWebVital).toHaveBeenCalledTimes(4)
    expect(target.recordWebVital).toHaveBeenNthCalledWith(1, {
      metric: 'lcp',
      value: 1800,
      route: '/producto/$model',
      release: 'abc1234',
      renderer: 'react-dom',
      attribution: 'img#hero',
    })
    expect(target.recordWebVital).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ metric: 'inp', attribution: 'button.cta' }),
    )
    expect(target.recordWebVital).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ metric: 'cls', attribution: 'div.grid' }),
    )
    expect(target.recordWebVital).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({ metric: 'ttfb', attribution: '' }),
    )
  })

  it('records each metric only once per page visit even if visibility changes repeatedly', () => {
    const target = sink()
    const report = createWebVitalsReporter({
      sink: target,
      initialRoute: '/',
      release: 'dev',
      renderer: 'react-dom',
    })

    report({ name: 'CLS', value: 0.05, navigationId: 7 })
    report({ name: 'CLS', value: 0.12, navigationId: 7 })

    expect(target.recordWebVital).toHaveBeenCalledTimes(1)
    expect(target.recordWebVital).toHaveBeenCalledWith(
      expect.objectContaining({ metric: 'cls', value: 0.05 }),
    )
  })

  it('anonymizes soft-navigation URLs so private Price-list link tokens are never recorded', () => {
    const target = sink()
    const report = createWebVitalsReporter({
      sink: target,
      initialRoute: '/',
      release: 'abc1234',
      renderer: 'redact',
    })

    report({
      name: 'LCP',
      value: 900,
      navigationId: 2,
      navigationType: 'soft-navigation',
      navigationURL: 'https://sanyilights.com.ar/lista/k7Qm2xVp9LrT4wNa?x=1',
      attribution: { target: 'img' },
    })

    expect(target.recordWebVital).toHaveBeenCalledWith({
      metric: 'lcp',
      value: 900,
      route: '/lista/$token',
      release: 'abc1234',
      renderer: 'redact',
      attribution: 'img',
    })
  })

  it('ignores metrics from unmeasured pages and negative or non-finite values', () => {
    const target = sink()
    const report = createWebVitalsReporter({
      sink: target,
      initialRoute: null,
      release: 'dev',
      renderer: 'react-dom',
    })

    report({ name: 'LCP', value: 1000, navigationId: 1 })
    report({ name: 'LCP', value: -1, navigationId: 8 })

    expect(target.recordWebVital).not.toHaveBeenCalled()
  })
})

describe('Sampling and measuring real-user navigation performance', () => {
  it('skips performance monitoring on unsampled page loads', () => {
    const target = sink()
    const router = stubRouter()
    const { observers, reports } = stubObservers()

    const dispose = installWebVitals({
      sink: target,
      router,
      observers,
      session: createMemoryTrackingSession(),
      random: () => 0.9,
    })

    expect(reports).toHaveLength(0)
    expect(router.listening()).toBe(0)
    dispose()
  })

  it('skips performance monitoring for automated or uncounted visits', () => {
    const target = sink()
    const router = stubRouter()
    const { observers, reports } = stubObservers()

    installWebVitals({
      sink: target,
      router,
      observers,
      session: createMemoryTrackingSession({ visitorId: null }),
      random: () => 0,
    })

    expect(reports).toHaveLength(0)
    expect(router.listening()).toBe(0)
  })

  it('starts measuring all core Web Vitals on a sampled visit and records reported samples', () => {
    const target = sink()
    const router = stubRouter()
    const { observers, reports } = stubObservers()

    installWebVitals({
      sink: target,
      router,
      observers,
      session: createMemoryTrackingSession(),
      random: () => 0,
    })

    expect(reports).toHaveLength(4)
    for (const entry of reports) {
      expect(entry.options.reportSoftNavs).toBe(true)
    }

    reports[0].report({
      name: 'LCP',
      value: 1200,
      navigationId: 1,
      attribution: { target: 'img#hero' },
    })
    expect(target.recordWebVital).toHaveBeenCalledWith(
      expect.objectContaining({
        metric: 'lcp',
        value: 1200,
        route: '/productos',
        attribution: 'img#hero',
      }),
    )
  })

  it('measures client-side page transition duration until the destination renders', () => {
    const target = sink()
    const router = stubRouter()
    const { observers } = stubObservers()
    let time = 100

    installWebVitals({
      sink: target,
      router,
      observers,
      session: createMemoryTrackingSession(),
      random: () => 0,
      now: () => time,
      frame: (callback) => callback(),
    })

    router.emit('onBeforeNavigate', { pathChanged: true })
    time = 175
    router.emit('onRendered', {
      pathChanged: true,
      toLocation: { pathname: '/producto/SPL-380' },
    })

    expect(target.recordWebVital).toHaveBeenCalledWith({
      metric: 'nav',
      value: 75,
      route: '/producto/$model',
      release: 'dev',
      renderer: 'react-dom',
      attribution: '',
    })
  })

  it('stops recording Web Vitals and navigation timings after teardown', () => {
    const target = sink()
    const router = stubRouter()
    const { observers, reports } = stubObservers()

    const dispose = installWebVitals({
      sink: target,
      router,
      observers,
      session: createMemoryTrackingSession(),
      random: () => 0,
      now: () => 100,
      frame: (callback) => callback(),
    })
    expect(router.listening()).toBe(2)

    dispose()

    expect(router.listening()).toBe(0)
    reports[0].report({ name: 'LCP', value: 1200, navigationId: 1 })
    router.emit('onBeforeNavigate', { pathChanged: true })
    router.emit('onRendered', {
      pathChanged: true,
      toLocation: { pathname: '/productos' },
    })
    expect(target.recordWebVital).not.toHaveBeenCalled()
  })

  it('ignores filter-only URL updates that do not navigate to a new page', () => {
    const target = sink()
    const router = stubRouter()
    const { observers } = stubObservers()

    installWebVitals({
      sink: target,
      router,
      observers,
      session: createMemoryTrackingSession(),
      random: () => 0,
      now: () => 100,
      frame: (callback) => callback(),
    })

    router.emit('onBeforeNavigate', { pathChanged: true })
    router.emit('onRendered', {
      pathChanged: false,
      toLocation: { pathname: '/productos' },
    })
    expect(target.recordWebVital).not.toHaveBeenCalled()
  })
})
