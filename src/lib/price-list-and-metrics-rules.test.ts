import { readFileSync } from 'node:fs'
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

// scripts/price-list-and-metrics.sql enforces the same limits and enums server-side.
// These checks fail when one side changes without the other.
const sql = readFileSync(resolve(process.cwd(), 'scripts/price-list-and-metrics.sql'), 'utf8')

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

describe('Price list and Site metrics rules: TS and SQL agree', () => {
  it('uses the same price-list column lengths and row cap', () => {
    expect(extractLimit(/length\(btrim\(sector\)\)\s+between\s+1\s+and\s+(\d+)\b/)).toBe(
      PRICE_LIST_LIMITS.sector,
    )
    expect(extractLimit(/length\(btrim\(family\)\)\s+between\s+1\s+and\s+(\d+)\b/)).toBe(
      PRICE_LIST_LIMITS.family,
    )
    expect(extractLimit(/length\(btrim\(name\)\)\s+between\s+1\s+and\s+(\d+)\b/)).toBe(
      PRICE_LIST_LIMITS.name,
    )
    expect(extractLimit(/length\(model\)\s*<=\s*(\d+)\b/)).toBe(PRICE_LIST_LIMITS.model)
    expect(extractLimit(/length\(pack_type\)\s*<=\s*(\d+)\b/)).toBe(PRICE_LIST_LIMITS.packType)
    expect(extractLimit(/pack_qty between 1 and (\d+)\b/)).toBe(PRICE_LIST_LIMITS.packQty)
    const pricePer = sql.match(/price_per in \(([^)]+)\)/)?.[1] ?? ''
    expect(Array.from(pricePer.matchAll(/'([^']*)'/g), (entry) => entry[1])).toEqual([...PRICE_PER])
    expect(extractLimit(/length\(btrim\(label\)\)\s+between\s+1\s+and\s+(\d+)\b/)).toBe(
      PRICE_LIST_LIMITS.linkLabel,
    )
    expect(extractLimit(/jsonb_array_length\(p_items\)\s*>\s*(\d+)\b/)).toBe(
      PRICE_LIST_LIMITS.maxItems,
    )
  })

  it('uses the same site_events enums and query length cap', () => {
    expect(extractQuotedList(/source in \(([^)]+)\)/)).toEqual([...SITE_EVENT_SOURCES].sort())
    expect(extractQuotedList(/p_source not in \(([^)]+)\)/)).toEqual([...SITE_EVENT_SOURCES].sort())
    expect(extractQuotedList(/site_events_kind_check\s+check \(kind in \(([^)]+)\)\)/)).toEqual(
      [...SITE_EVENT_KINDS].sort(),
    )
    expect(extractQuotedList(/p_kind not in \(([^)]+)\)/)).toEqual([...TRACKED_EVENT_KINDS].sort())
    expect(
      extractQuotedList(/site_events_page_check\s+check \(page is null or page in \(([^)]+)\)\)/),
    ).toEqual([...SITE_PAGES].sort())
    expect(extractQuotedList(/p_page not in \(([^)]+)\)/)).toEqual([...SITE_PAGES].sort())
    expect(
      extractQuotedList(
        /site_events_channel_check\s+check \(channel is null or channel in \(([^)]+)\)\)/,
      ),
    ).toEqual([...CHANNELS].sort())
    expect(extractQuotedList(/p_channel in \(([^)]+)\)/)).toEqual([...CHANNELS].sort())
    expect(extractLimit(/length\(query\)\s*<=\s*(\d+)\b/)).toBe(MAX_QUERY_LENGTH)
    expect(extractLimit(/left\(p_query,\s*(\d+)\)/)).toBe(MAX_QUERY_LENGTH)
  })

  it('rejects in TS what SQL would reject in a price-list CSV, before any request', () => {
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
