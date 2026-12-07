import { describe, expect, it } from 'bun:test'
import { createSupabaseCatalogStore } from './catalog-store'
import { parseSiteSettings } from './site-settings'

type Response = {
  data?: Array<unknown> | null
  count?: number
  error?: { message: string; code?: string } | null
}

function fakeStore(responses: Record<string, Response>) {
  const client: any = {
    from(table: string) {
      const response = responses[table] ?? { data: [], error: null }
      const leaf = Object.assign(Promise.resolve(response), {
        returns: () => Promise.resolve(response),
      })
      return {
        select: () =>
          Object.assign(Promise.resolve(response), {
            returns: () => Promise.resolve(response),
            order: () => leaf,
          }),
      }
    },
  }
  return createSupabaseCatalogStore(client)
}

describe('Loading Site sections from storage', () => {
  it('falls back to default Site sections when the settings table does not exist yet', async () => {
    const store = fakeStore({
      site_settings: { error: { message: 'missing', code: 'PGRST205' } },
    })
    await expect(store.loadSiteSettings()).resolves.toEqual(parseSiteSettings(null))
  })

  it('reports unexpected Site section loading errors', async () => {
    const store = fakeStore({
      site_settings: { error: { message: 'offline', code: '500' } },
    })
    await expect(store.loadSiteSettings()).rejects.toThrow(
      'No se pudo cargar la configuración del sitio',
    )
  })
})

it('refuses to run media cleanup when Product references are truncated', async () => {
  const data = [{ images: ['https://example.com/light.jpg'] }]
  const complete = fakeStore({ products: { data, count: 1 } })
  await expect(complete.loadProductMedia()).resolves.toEqual(data)

  const capped = fakeStore({ products: { data, count: 2 } })
  await expect(capped.loadProductMedia()).rejects.toThrow('verificar los archivos')
})

it('collects every media URL referenced by Products and Site sections', async () => {
  const store = fakeStore({
    products: { data: [{ images: ['image'], contents: ['manual'], videos: null }], count: 1 },
    site_settings: {
      data: [
        {
          key: 'clients',
          value: [{ id: '1', company: 'Co', logo: 'https://example.com/logo.png', link: '' }],
        },
        {
          key: 'videos',
          value: {
            items: [{ id: 'v', title: 'Demo', url: 'https://example.com/demo.mp4' }],
            channelUrl: '',
          },
        },
      ],
      error: null,
    },
  })
  const urls = await store.loadReferencedMediaUrls()
  expect(urls).toEqual(
    expect.arrayContaining([
      'image',
      'manual',
      'https://example.com/logo.png',
      'https://example.com/demo.mp4',
    ]),
  )
  expect(urls).toEqual(
    expect.arrayContaining(parseSiteSettings(null).hero.map((slide) => slide.src)),
  )
})

it('aborts media reference scanning when Site sections cannot be loaded', async () => {
  const store = fakeStore({
    products: { data: [], count: 0 },
    site_settings: { error: { message: 'offline', code: '500' } },
  })
  await expect(store.loadReferencedMediaUrls()).rejects.toThrow()
})
