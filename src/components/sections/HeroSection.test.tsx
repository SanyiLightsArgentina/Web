import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { screen } from '@testing-library/react'
import { expect, it } from 'bun:test'
import { BackendProvider } from '@/hooks/use-backend'
import { queryKeys } from '@/lib/queries'
import { parseSiteSettings } from '@/lib/site-settings'
import { testBackend } from '@/test/backend'
import { renderRoutes } from '@/test/router'
import { HeroSection } from './HeroSection'

it('loads an image hero slide eagerly with high priority', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const settings = parseSiteSettings([
    {
      key: 'hero',
      value: [
        {
          type: 'image',
          src: 'https://example.com/hero.webp',
          title: 'SPL LED 800',
          subtitle: 'LED moving head',
          productRoute: '/productos',
          new: false,
        },
      ],
    },
  ])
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

  const image = screen.getByRole('img', { name: 'SPL LED 800' })
  expect(image).toHaveAttribute('loading', 'eager')
  expect(image).toHaveAttribute('fetchpriority', 'high')
})
