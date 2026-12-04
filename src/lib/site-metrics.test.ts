import { describe, expect, it } from 'vitest'
import { channelFor, normalizeSearch, pageFor } from './site-metrics'

describe('pageFor', () => {
  it('groups paths into site sections', () => {
    expect(pageFor('/')).toBe('home')
    expect(pageFor('/productos')).toBe('catalog')
    expect(pageFor('/producto/SPL-LED-800')).toBe('product')
    expect(pageFor('/about')).toBe('about')
    expect(pageFor('/videos')).toBe('videos')
    expect(pageFor('/soporte')).toBe('support')
    expect(pageFor('/lista/k7Qm2xVp9LrT4wNa')).toBe('price_list')
    expect(pageFor('/no-existe')).toBe('other')
  })

  it('skips the admin and paths that only redirect', () => {
    expect(pageFor('/admin')).toBeNull()
    expect(pageFor('/products')).toBeNull()
    expect(pageFor('/download-center')).toBeNull()
  })
})

describe('channelFor', () => {
  const visit = (referrer: string, extra: { pathname?: string; search?: string } = {}) =>
    channelFor({ pathname: extra.pathname ?? '/', search: extra.search ?? '', referrer, origin: 'https://sanyi.com.ar' })

  it('reads the referring site', () => {
    expect(visit('https://www.google.com/')).toBe('google')
    expect(visit('https://www.google.com.ar/')).toBe('google')
    expect(visit('https://duckduckgo.com/')).toBe('search')
    expect(visit('https://l.instagram.com/?u=x')).toBe('instagram')
    expect(visit('https://m.facebook.com/')).toBe('facebook')
    expect(visit('https://youtu.be/abc')).toBe('youtube')
    expect(visit('https://some-blog.com/post')).toBe('other')
  })

  it('treats no referrer, the site itself and bad referrers as direct', () => {
    expect(visit('')).toBe('direct')
    expect(visit('https://sanyi.com.ar/productos')).toBe('direct')
    expect(visit('not a url')).toBe('direct')
  })

  it('prefers a price-list link, then a utm_source tag', () => {
    expect(visit('https://www.google.com/', { pathname: '/lista/abc' })).toBe('price_list')
    expect(visit('', { search: '?utm_source=ig' })).toBe('instagram')
    expect(visit('', { search: '?utm_source=WhatsApp' })).toBe('whatsapp')
    expect(visit('', { search: '?utm_source=newsletter' })).toBe('other')
  })
})

describe('normalizeSearch', () => {
  it('trims, lowercases and drops one-letter searches', () => {
    expect(normalizeSearch('  Beam   260 ')).toBe('beam 260')
    expect(normalizeSearch('b')).toBeNull()
  })
})
