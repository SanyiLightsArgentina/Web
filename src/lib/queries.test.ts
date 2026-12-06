import { describe, expect, it, vi } from 'bun:test'
import { QueryClient } from '@tanstack/react-query'
import { clearPanelQueries, invalidateAfterWrite, queryKeys } from './queries'

function fakeClient() {
  const client = new QueryClient()
  vi.spyOn(client, 'invalidateQueries').mockResolvedValue()
  return client
}

describe('invalidateAfterWrite', () => {
  it('refreshes only the reads a Product write makes stale', async () => {
    const client = fakeClient()
    await invalidateAfterWrite(client, 'product')
    expect(client.invalidateQueries).toHaveBeenCalledTimes(1)
    expect(client.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['products'] })
  })

  it('refreshes Category labels on Products when a Category changes', async () => {
    const client = fakeClient()
    await invalidateAfterWrite(client, 'category')
    expect(client.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['products'] })
    expect(client.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['categories'] })
  })

  it('refreshes site settings for Category order and Site section saves', async () => {
    for (const kind of ['category-order', 'site-section'] as const) {
      const client = fakeClient()
      await invalidateAfterWrite(client, kind)
      expect(client.invalidateQueries).toHaveBeenCalledTimes(1)
      expect(client.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['site-settings'] })
    }
  })

  it('refreshes price-list items and settings on a price-list write, and links on a price-link write', async () => {
    const listClient = fakeClient()
    await invalidateAfterWrite(listClient, 'price-list')
    expect(listClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['price-list-items'] })
    expect(listClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['price-list-settings'] })

    const linkClient = fakeClient()
    await invalidateAfterWrite(linkClient, 'price-link')
    expect(linkClient.invalidateQueries).toHaveBeenCalledTimes(1)
    expect(linkClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['price-list-links'] })
  })
})

describe('clearPanelQueries', () => {
  it('evicts every panel read and metrics period, leaving public reads alone', () => {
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
