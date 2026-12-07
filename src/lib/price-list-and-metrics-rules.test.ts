import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'bun:test'
import { PRICE_LIST_LIMITS, PRICE_PER, parsePriceListCsv } from './price-list'
import {
  CHANNELS,
  MAX_QUERY_LENGTH,
  SITE_EVENT_KINDS,
  SITE_EVENT_SOURCES,
  SITE_PAGES,
  TRACKED_EVENT_KINDS,
} from './site-metrics'
import type { SiteEvent } from './site-metrics'

// Compile-time guard: SiteEvent['kind'] and TRACKED_EVENT_KINDS cannot drift apart.
type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never
const _trackedKindsMatchSiteEvent: Exact<SiteEvent['kind'], (typeof TRACKED_EVENT_KINDS)[number]> =
  true
void _trackedKindsMatchSiteEvent

// supabase/migrations defines the tables and functions, and enforces the same limits and
// enums server-side. These checks fail when one side changes without the other.
const migrations = resolve(process.cwd(), 'supabase/migrations')
const sql = readdirSync(migrations)
  .sort()
  .map((file) => readFileSync(resolve(migrations, file), 'utf8'))
  .join('\n')
  // pg_dump quotes every identifier; read it as plain SQL.
  .replaceAll(/"(\w+)"/g, '$1')

function extractQuotedList(pattern: RegExp): Array<string> {
  const match = sql.match(pattern)
  if (!match) {
    throw new Error(`SQL pattern not found: ${pattern}`)
  }
  return Array.from(match[1].matchAll(/'([^']+)'/g), (entry) => entry[1]).sort()
}

function extractLimit(pattern: RegExp): number {
  const match = sql.match(pattern)
  if (!match) {
    throw new Error(`SQL limit pattern not found: ${pattern}`)
  }
  return Number(match[1])
}

/** The last line declaring a named table check, e.g. `price_list_items_sector_check`. */
function constraintLine(name: string): string {
  const line = sql.match(new RegExp(`${name}\\s+CHECK \\([^\\n]*`, 'g'))?.at(-1)
  if (!line) {
    throw new Error(`SQL constraint not found: ${name}`)
  }
  return line
}

function constraintLimit(name: string): number {
  const limit = constraintLine(name).match(/<= (\d+)/)
  if (!limit) {
    throw new Error(`SQL constraint has no upper bound: ${name}`)
  }
  return Number(limit[1])
}

function constraintValues(name: string): Array<string> {
  return Array.from(constraintLine(name).matchAll(/'([^']*)'/g), (entry) => entry[1]).sort()
}

describe('Keeping client and database rules aligned for Price list and Site metrics', () => {
  it('enforces the same Price list field length limits and maximum item count in client and database', () => {
    expect(constraintLimit('price_list_items_sector_check')).toBe(PRICE_LIST_LIMITS.sector)
    expect(constraintLimit('price_list_items_family_check')).toBe(PRICE_LIST_LIMITS.family)
    expect(constraintLimit('price_list_items_name_check')).toBe(PRICE_LIST_LIMITS.name)
    expect(constraintLimit('price_list_items_model_check')).toBe(PRICE_LIST_LIMITS.model)
    expect(constraintLimit('price_list_items_pack_type_check')).toBe(PRICE_LIST_LIMITS.packType)
    expect(constraintLimit('price_list_items_pack_qty_check')).toBe(PRICE_LIST_LIMITS.packQty)
    expect(constraintValues('price_list_items_price_per_check')).toEqual([...PRICE_PER].sort())
    expect(constraintLimit('price_list_links_label_check')).toBe(PRICE_LIST_LIMITS.linkLabel)
    expect(extractLimit(/jsonb_array_length\(p_items\)\s*>\s*(\d+)/)).toBe(
      PRICE_LIST_LIMITS.maxItems,
    )
  })

  it('enforces the same Site metrics event types and search query length limit in client and database', () => {
    expect(constraintValues('site_events_source_check')).toEqual([...SITE_EVENT_SOURCES].sort())
    expect(extractQuotedList(/p_source not in \(([^)]+)\)/)).toEqual([...SITE_EVENT_SOURCES].sort())
    expect(constraintValues('site_events_kind_check')).toEqual([...SITE_EVENT_KINDS].sort())
    expect(extractQuotedList(/p_kind not in \(([^)]+)\)/)).toEqual([...TRACKED_EVENT_KINDS].sort())
    expect(constraintValues('site_events_page_check')).toEqual([...SITE_PAGES].sort())
    expect(extractQuotedList(/p_page not in \(([^)]+)\)/)).toEqual([...SITE_PAGES].sort())
    expect(constraintValues('site_events_channel_check')).toEqual([...CHANNELS].sort())
    expect(extractQuotedList(/p_channel in \(([^)]+)\)/)).toEqual([...CHANNELS].sort())
    expect(extractLimit(/length\(query\)\s*<=\s*(\d+)/)).toBe(MAX_QUERY_LENGTH)
    expect(extractLimit(/left\(p_query,\s*(\d+)\)/)).toBe(MAX_QUERY_LENGTH)
  })

  it('rejects oversized Price list spreadsheets client-side before sending a request', () => {
    const header = 'sector;familia;nombre;modelo;precio;unidad;embalaje;nuevo;imagen'
    const longName = 'x'.repeat(PRICE_LIST_LIMITS.name + 1)
    const longSector = 's'.repeat(PRICE_LIST_LIMITS.sector + 1)
    const oversized = parsePriceListCsv(`${header}\n${longSector};Beam;${longName};M1;100;u;c;;`)
    expect(oversized.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining(`sector supera los ${PRICE_LIST_LIMITS.sector}`),
        expect.stringContaining(`nombre supera los ${PRICE_LIST_LIMITS.name}`),
      ]),
    )

    // 60 supplementary Unicode code points fit PostgreSQL length(sector) <= 60.
    const emojiSector = '💡'.repeat(PRICE_LIST_LIMITS.sector)
    expect(parsePriceListCsv(`${header}\n${emojiSector};Beam;Lamp;M1;100;;;;`).errors).toEqual([])

    const tooManyRows = [
      header,
      ...Array.from(
        { length: PRICE_LIST_LIMITS.maxItems + 1 },
        (_, i) => `Ilum;Beam;Item ${i};M${i};100;;;;`,
      ),
    ].join('\n')
    expect(parsePriceListCsv(tooManyRows).errors).toContain(
      `La lista no puede tener más de ${PRICE_LIST_LIMITS.maxItems} equipos.`,
    )
  })
})
