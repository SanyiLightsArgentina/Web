import { act, renderHook } from '@testing-library/react'
import { RouterContextProvider } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'bun:test'
import type { SiteMetricsStore } from '@/lib/site-metrics'
import { backendWrapper } from '@/test/backend'
import { createTestRouter } from '@/test/router'
import { SEARCH_SETTLE_MS, useTrackPageViews, useTrackSearch } from './use-track'

function wrapper(metrics: Partial<SiteMetricsStore>, path = '/producto/SPL-380') {
  const router = createTestRouter(path)
  return backendWrapper({ metrics }, ({ children }: { children: ReactNode }) => (
    <RouterContextProvider router={router}>{children}</RouterContextProvider>
  ))
}

afterEach(() => vi.useRealTimers())

describe('useTrackPageViews', () => {
  it('starts the visit through the store and records the first page channel', () => {
    const track = vi.fn(async () => {})
    const startsVisit = vi.fn(() => true)

    renderHook(() => useTrackPageViews(), { wrapper: wrapper({ track, startsVisit }) })

    expect(startsVisit).toHaveBeenCalledOnce()
    expect(track).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'page_view', page: 'product', channel: expect.any(String) }),
    )
  })

  it('records later pages without a channel', () => {
    const track = vi.fn(async () => {})
    const startsVisit = vi.fn(() => false)

    renderHook(() => useTrackPageViews(), { wrapper: wrapper({ track, startsVisit }) })

    expect(track).toHaveBeenCalledWith({ kind: 'page_view', page: 'product', channel: null })
  })

  it('does not record unmeasured pages', () => {
    const track = vi.fn(async () => {})
    const startsVisit = vi.fn(() => true)

    renderHook(() => useTrackPageViews(), { wrapper: wrapper({ track, startsVisit }, '/admin') })

    expect(startsVisit).not.toHaveBeenCalled()
    expect(track).not.toHaveBeenCalled()
  })
})

describe('useTrackSearch', () => {
  it('records a search only after typing settles', () => {
    vi.useFakeTimers()
    const track = vi.fn(async () => {})

    renderHook(() => useTrackSearch('  Beam 380 ', 4), { wrapper: wrapper({ track }) })
    expect(track).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(SEARCH_SETTLE_MS)
    })
    expect(track).toHaveBeenCalledWith({
      kind: 'search',
      query: 'beam 380',
      results: 4,
      source: 'site',
    })
  })
})
