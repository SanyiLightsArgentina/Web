import { describe, expect, it } from 'bun:test'
import {
  parseArgs,
  rewriteMediaValue,
  r2MediaPrefix,
  supabaseMediaPrefix,
} from './media-url-backfill.mjs'

const supabasePrefix = supabaseMediaPrefix('https://proj.supabase.co')
const r2Prefix = r2MediaPrefix('https://media.test/')

describe('media URL backfill rewriting (#102)', () => {
  it('rewrites Supabase public URLs to the media origin, preserving suffixes', () => {
    const url = `${supabasePrefix}product-images/products/A/x.webp?v=2#photo`
    expect(rewriteMediaValue(url, supabasePrefix, r2Prefix)).toEqual({
      value: `https://media.test/media/product-images/products/A/x.webp?v=2#photo`,
      replacements: 1,
    })
  })

  it('rewrites nested JSON values (hero slides, client logos) and counts them', () => {
    const value = {
      hero: [{ src: `${supabasePrefix}product-videos/site/hero/x.mp4`, title: 'Hola' }],
      clients: [{ logo: `${supabasePrefix}product-images/clients/1/logo.png` }, { logo: '' }],
      channelUrl: 'https://youtube.example/',
    }
    const result = rewriteMediaValue(value, supabasePrefix, r2Prefix)
    expect(result.replacements).toBe(2)
    expect(result.value.hero[0].src).toBe('https://media.test/media/product-videos/site/hero/x.mp4')
    expect(result.value.clients[1].logo).toBe('')
    expect(result.value.channelUrl).toBe('https://youtube.example/')
    // The input is not mutated.
    expect(value.hero[0].src).toContain('supabase.co')
  })

  it('leaves external URLs and non-strings untouched', () => {
    expect(rewriteMediaValue('https://example.com/x.png', supabasePrefix, r2Prefix)).toEqual({
      value: 'https://example.com/x.png',
      replacements: 0,
    })
    expect(rewriteMediaValue(null, supabasePrefix, r2Prefix)).toEqual({
      value: null,
      replacements: 0,
    })
    expect(rewriteMediaValue(['a', 3], supabasePrefix, r2Prefix)).toEqual({
      value: ['a', 3],
      replacements: 0,
    })
  })

  it('round-trips with the reverse prefixes (rollback)', () => {
    const url = `${supabasePrefix}product-images/price-list/x.webp`
    const forward = rewriteMediaValue(url, supabasePrefix, r2Prefix).value
    expect(rewriteMediaValue(forward, r2Prefix, supabasePrefix)).toEqual({
      value: url,
      replacements: 1,
    })
  })

  it('parses --apply and --reverse, defaulting to a dry run', () => {
    expect(parseArgs([])).toEqual({ apply: false, reverse: false })
    expect(parseArgs(['--apply'])).toEqual({ apply: true, reverse: false })
    expect(parseArgs(['--reverse', '--apply'])).toEqual({ apply: true, reverse: true })
    expect(() => parseArgs(['--yes'])).toThrow(/Unknown argument/)
  })
})
