import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, screen } from '@testing-library/react'
import { expect, it, spyOn } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import { queryKeys } from '@/lib/queries'
import { parseSiteSettings } from '@sanyi/core/site-settings'
import { testBackend } from '@/test/backend'
import { renderRoutes } from '@/test/router'
import { HeroSection } from './HeroSection'

async function renderHero(settings: ReturnType<typeof parseSiteSettings>) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  queryClient.setQueryData(queryKeys.siteSettings, settings)
  queryClient.setQueryData(queryKeys.products, [])
  queryClient.setQueryData(queryKeys.categories, [])
  const backend = testBackend({
    catalog: {
      loadSiteSettings: async () => settings,
      loadProducts: async () => [],
      loadCategories: async () => [],
    },
  })

  await renderRoutes('/', [
    {
      path: '/',
      element: (
        <BackendProvider backend={backend}>
          <QueryClientProvider client={queryClient}>
            <HeroSection />
          </QueryClientProvider>
        </BackendProvider>
      ),
    },
  ])
}

it('preserves uploaded hero video playback state when switching slides', async () => {
  await renderHero(videoSettings())
  const first = document.querySelector('video')
  expect(first).not.toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Ver diapositiva 2' }))
  expect(first).toBeInTheDocument()
  expect(first?.closest('[hidden]')).not.toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Ver diapositiva 1' }))
  expect(document.querySelector('video')).toBe(first)
  expect(first?.closest('[hidden]')).toBeNull()
})

it('pauses hero video when scrolled out of view or in a background tab and resumes when visible', async () => {
  const play = spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  const pause = spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  const originalVisibility = Object.getOwnPropertyDescriptor(document, 'visibilityState')
  let visibility: DocumentVisibilityState = 'visible'
  Object.defineProperty(document, 'visibilityState', { get: () => visibility, configurable: true })
  const originalObserver = globalThis.IntersectionObserver
  let intersect: ((isIntersecting: boolean) => void) | undefined
  class Observer {
    constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
      intersect = (isIntersecting) => act(() => callback([{ isIntersecting }]))
    }
    observe() {}
    disconnect() {}
  }
  Object.defineProperty(globalThis, 'IntersectionObserver', { value: Observer, configurable: true })
  try {
    await renderHero(videoSettings())
    expect(play).not.toHaveBeenCalled()
    intersect?.(true)
    expect(play).toHaveBeenCalledTimes(1)
    pause.mockClear()
    visibility = 'hidden'
    fireEvent(document, new Event('visibilitychange'))
    expect(pause).toHaveBeenCalledTimes(1)

    intersect?.(false)
    visibility = 'visible'
    fireEvent(document, new Event('visibilitychange'))
    expect(play).toHaveBeenCalledTimes(1)

    intersect?.(true)
    expect(play).toHaveBeenCalledTimes(2)
    pause.mockClear()
    intersect?.(false)
    expect(pause).toHaveBeenCalledTimes(1)
  } finally {
    Object.defineProperty(globalThis, 'IntersectionObserver', {
      value: originalObserver,
      configurable: true,
    })
    if (originalVisibility) {
      Object.defineProperty(document, 'visibilityState', originalVisibility)
    } else {
      Reflect.deleteProperty(document, 'visibilityState')
    }
    pause.mockRestore()
    play.mockRestore()
  }
})

it('reuses the same YouTube player across hero slides that share a video URL', async () => {
  await renderHero(videoSettings('https://youtu.be/dQw4w9WgXcQ'))
  const embed = screen.getByTitle('first')
  fireEvent.click(screen.getByRole('button', { name: 'Ver diapositiva 2' }))
  expect(screen.getByTitle('second')).toBe(embed)
})

function videoSettings(sharedSrc?: string) {
  return parseSiteSettings([
    {
      key: 'hero',
      value: ['first', 'second'].map((title) => ({
        type: 'video',
        src: sharedSrc ?? `https://example.com/${title}.mp4`,
        title,
        subtitle: '',
        productRoute: '/productos',
        new: false,
      })),
    },
  ])
}
