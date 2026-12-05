import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'bun:test'
import { siteSectionSaveError } from './site-section-store'
import {
  defaultSettings,
  parseSiteSettings,
  prepareSiteSection,
  SITE_SECTION_LIMITS,
} from './site-settings'

// save_site_section (supabase/migrations) enforces the same rules server-side. These checks
// fail when one side changes without the other.
const migrations = resolve(process.cwd(), 'supabase/migrations')
const sql = readdirSync(migrations)
  .sort()
  .map((file) => readFileSync(resolve(migrations, file), 'utf8'))
  .join('\n')
// Only save_site_section: other functions raise their own errors.
// The latest definition wins, so read the last one.
const sectionFn = sql.slice(
  sql.lastIndexOf('CREATE OR REPLACE FUNCTION "public"."save_site_section"'),
  sql.lastIndexOf('ALTER FUNCTION "public"."save_site_section"'),
)
const raised = Array.from(sectionFn.matchAll(/raise exception '([^']+)'/g), (match) => match[1])

const makeClient = (id: string, company = 'Co') => ({ id, company, logo: '', link: '' })

describe('Site section rules: TS and save_site_section agree', () => {
  it('accepts exactly the Site section keys', () => {
    const keys = Object.keys(defaultSettings).sort()
    const heroLists = (sectionFn.match(/not in \(([^)]+)\)/g) ?? []).filter((list) =>
      list.includes("'hero'"),
    )
    expect(heroLists.length).toBeGreaterThan(0)
    for (const list of heroLists) {
      const listed = (list.match(/'([^']+)'/g) ?? []).map((key) => key.slice(1, -1)).sort()
      expect(listed.length).toBeGreaterThan(0)
      expect(listed).toEqual(keys)
    }
  })

  it('uses the same limits', () => {
    expect(sectionFn).toContain(`jsonb_array_length(p_value) > ${SITE_SECTION_LIMITS.maxClients}`)
    expect(sectionFn).toContain(`not between 1 and ${SITE_SECTION_LIMITS.maxCompanyLength}`)
    expect(sectionFn).toContain(
      `octet_length(p_value::text) > ${SITE_SECTION_LIMITS.maxSectionBytes}`,
    )
  })

  it('treats category ID 0 as invalid on write, on read and in SQL', () => {
    expect(sectionFn).toContain("v !~ '^[1-9][0-9]*$'")
    expect(() => prepareSiteSection({ key: 'category_order', value: [0, 1] })).toThrow('orden')
    expect(parseSiteSettings([{ key: 'category_order', value: [0, 1] }]).category_order).toEqual([
      1,
    ])
  })

  it('keeps the clients section hidden unless a boolean says otherwise', () => {
    expect(sectionFn).toContain("p_key = 'clients_visible' and jsonb_typeof(p_value) <> 'boolean'")
    expect(parseSiteSettings(null).clients_visible).toBe(false)
    expect(parseSiteSettings([{ key: 'clients_visible', value: 'yes' }]).clients_visible).toBe(
      false,
    )
    expect(parseSiteSettings([{ key: 'clients_visible', value: true }]).clients_visible).toBe(true)
  })

  it('rejects in TS what SQL would reject for clients, before any request', () => {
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

  it('maps every exception save_site_section raises to an admin message', () => {
    expect(raised.length).toBeGreaterThan(5)
    const session = siteSectionSaveError({})
    for (const message of raised) {
      const shown = siteSectionSaveError({
        message,
        code: message === 'Admin session required' ? '42501' : 'P0001',
      })
      if (message === 'Admin session required') {
        expect(shown).toBe(session)
      } else {
        expect(shown, message).not.toBe(session)
      }
    }
  })
})
