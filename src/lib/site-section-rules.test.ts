import { describe, expect, it } from 'bun:test'
import { siteSectionSaveError } from './site-section-store'
import { parseSiteSettings, prepareSiteSection, SITE_SECTION_LIMITS } from './site-settings'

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

  it('explains every rejection the Worker can send', () => {
    const session = siteSectionSaveError('Admin session required')
    expect(siteSectionSaveError('')).toBe(session)
    for (const message of [
      'Too many clients',
      'Duplicate client IDs',
      'Content too large',
      'Expected array',
      'Expected object',
      'Invalid setting',
      'Invalid hero slides',
      'Invalid videos',
      'Invalid contact settings',
      'Invalid category IDs',
      'Invalid clients',
      'Invalid clients visibility',
    ]) {
      expect(siteSectionSaveError(message), message).not.toBe(session)
    }
  })
})
