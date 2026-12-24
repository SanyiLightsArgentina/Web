import { describe, expect, it } from 'bun:test'
import {
  defaultSettings,
  parseSiteSettings,
  prepareSiteSection,
  SITE_SECTION_LIMITS,
  siteSectionProblem,
} from './site-settings.ts'

const makeClient = (id: string, company = 'Co') => ({ id, company, logo: '', link: '' })

describe('Validating Site sections before saving', () => {
  it('rejects Category ID 0 on read and before saving', () => {
    expect(() => prepareSiteSection({ key: 'category_order', value: [0, 1] })).toThrow('orden')
    expect(parseSiteSettings([{ key: 'category_order', value: [0, 1] }]).category_order).toEqual([
      1,
    ])
  })

  it('keeps the clients Site section hidden unless explicitly enabled with a boolean', () => {
    expect(parseSiteSettings(null).clients_visible).toBe(false)
    expect(parseSiteSettings([{ key: 'clients_visible', value: 'yes' }]).clients_visible).toBe(
      false,
    )
    expect(parseSiteSettings([{ key: 'clients_visible', value: true }]).clients_visible).toBe(true)
  })

  it('rejects invalid client lists client-side before sending a save request', () => {
    const many = Array.from({ length: SITE_SECTION_LIMITS.maxClients + 1 }, (_, index) =>
      makeClient(String(index)),
    )
    expect(() => prepareSiteSection({ key: 'clients', value: many })).toThrow(
      String(SITE_SECTION_LIMITS.maxClients),
    )
    expect(() =>
      prepareSiteSection({
        key: 'clients',
        value: [makeClient('1', 'x'.repeat(SITE_SECTION_LIMITS.maxCompanyLength + 1))],
      }),
    ).toThrow()
    expect(() =>
      prepareSiteSection({
        key: 'clients',
        value: [makeClient('1', 'x'.repeat(SITE_SECTION_LIMITS.maxCompanyLength))],
      }),
    ).not.toThrow()
    expect(() =>
      prepareSiteSection({ key: 'clients', value: [makeClient('1'), makeClient('1')] }),
    ).toThrow('repetidas')
    expect(() => prepareSiteSection({ key: 'clients', value: [makeClient('')] })).toThrow()
  })

  it('rejects anything that is not a Site section, whoever sends it', () => {
    const broken: Array<[string, unknown]> = [
      ['unknown', {}],
      ['hero', []],
      ['hero', [{ type: 'image', src: 'notaurl', title: 'A', productRoute: '/productos' }]],
      ['videos', null],
      [
        'videos',
        { channelUrl: 'https://youtube.com', items: [{ title: 'A', url: 'https://x.y' }] },
      ],
      ['contact', { phone: '123' }],
      ['category_order', { 0: 1 }],
      ['category_order', [1, 1]],
      ['clients', 'no'],
      ['clients', [null]],
      ['clients_visible', 'yes'],
      ['clients', [makeClient('1', 'x'.repeat(SITE_SECTION_LIMITS.maxSectionBytes))]],
    ]
    for (const [key, value] of broken) {
      expect(siteSectionProblem(key, value), key).toBeString()
    }
    for (const [key, value] of Object.entries(defaultSettings)) {
      expect(siteSectionProblem(key, value), key).toBeNull()
    }
  })
})
