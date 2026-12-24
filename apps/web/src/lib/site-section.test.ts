import { describe, expect, it } from 'bun:test'
import { defaultSettings, prepareSiteSection } from '@sanyi/core/site-settings'

describe('Validating Site section content', () => {
  it('accepts default Site sections and empty optional Videos or Clients lists', () => {
    expect(() => prepareSiteSection({ key: 'hero', value: defaultSettings.hero })).not.toThrow()
    expect(() =>
      prepareSiteSection({ key: 'contact', value: defaultSettings.contact }),
    ).not.toThrow()
    expect(() =>
      prepareSiteSection({
        key: 'videos',
        value: { channelUrl: 'https://youtube.com', items: [] },
      }),
    ).not.toThrow()
    expect(prepareSiteSection({ key: 'clients', value: [] })).toEqual({ key: 'clients', value: [] })
  })
  it('rejects an empty hero carousel, external hero destinations, and unsupported video hosts', () => {
    expect(() => prepareSiteSection({ key: 'hero', value: [] })).toThrow('slide')
    expect(() =>
      prepareSiteSection({
        key: 'hero',
        value: [{ ...defaultSettings.hero[0], productRoute: '//elsewhere.test' }],
      }),
    ).toThrow('ruta')
    expect(() =>
      prepareSiteSection({
        key: 'videos',
        value: {
          channelUrl: 'https://youtube.com',
          items: [{ id: '1', title: 'Demo', url: 'https://vimeo.com/123' }],
        },
      }),
    ).toThrow('YouTube')
  })
  it('rejects invalid WhatsApp numbers, blank client names, and duplicate Category order IDs', () => {
    expect(() =>
      prepareSiteSection({ key: 'contact', value: { ...defaultSettings.contact, phone: '+123' } }),
    ).toThrow('WhatsApp')
    expect(() =>
      prepareSiteSection({
        key: 'clients',
        value: [{ id: '1', company: ' ', logo: '', link: '' }],
      }),
    ).toThrow('empresa')
    expect(() => prepareSiteSection({ key: 'category_order', value: [1, 1] })).toThrow('orden')
    expect(() => prepareSiteSection({ key: 'category_order', value: [1, 2] })).not.toThrow()
  })
})
