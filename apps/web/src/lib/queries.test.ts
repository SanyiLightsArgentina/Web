import { describe, expect, it } from 'bun:test'
import { QueryClient } from '@tanstack/react-query'
import { clearPanelQueries, queryKeys } from './queries'

describe('Clearing private panel cache on sign-out', () => {
  it('removes every private panel and Site metrics cache entry while keeping public catalog data', () => {
    const client = new QueryClient()
    const panelKeys = [
      queryKeys.priceListLinks,
      queryKeys.priceListItems,
      queryKeys.priceListSettings,
      queryKeys.sellers,
      queryKeys.linkMetrics(7),
      queryKeys.linkMetrics(30),
      queryKeys.siteMetrics(90),
      queryKeys.webVitals(7),
    ]
    for (const queryKey of panelKeys) {
      client.setQueryData(queryKey, { private: true })
    }
    client.setQueryData(queryKeys.products, ['public'])
    client.setQueryData(queryKeys.categories, ['public'])

    clearPanelQueries(client)

    for (const queryKey of panelKeys) {
      expect(client.getQueryData(queryKey)).toBeUndefined()
    }
    expect(client.getQueryData(queryKeys.products)).toEqual(['public'])
    expect(client.getQueryData(queryKeys.categories)).toEqual(['public'])
  })
})
