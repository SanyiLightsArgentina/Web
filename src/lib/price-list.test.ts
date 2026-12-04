import { describe, expect, it } from 'bun:test'
import {
  groupPriceList,
  parsePrice,
  parsePriceListCsv,
  priceListToCsv,
  searchPriceList,
  siteModelFor,
  siteProductIndex,
  formatPrice,
  formatUpdatedOn,
  comparePriceLists,
  createSupabasePriceListStore,
  describeExpiry,
  linkStatus,
} from './price-list'
import type { PriceListItem } from './price-list'

const item = (id: number, fields: Partial<PriceListItem>): PriceListItem => ({
  id,
  sector: 'Iluminación',
  family: 'Beam',
  name: `Equipo ${id}`,
  model: `M-${id}`,
  price: 100,
  unit: '',
  pack: '',
  is_new: false,
  image: '',
  ...fields,
})

describe('parsePrice', () => {
  it.each([
    ['5000', 5000],
    ['5.000', 5000],
    ['5.000,50', 5000.5],
    ['1,250.5', 1250.5],
    ['US$ 1.250', 1250],
    ['12,5', 12.5],
    ['0.5', 0.5],
  ])('reads %s', (raw, value) => expect(parsePrice(raw)).toBe(value))
  it('treats blank and "consultar" as no price, and rejects text', () => {
    expect(parsePrice('')).toBeNull()
    expect(parsePrice('Consultar')).toBeNull()
    expect(parsePrice('mil')).toBeUndefined()
    expect(parsePrice('-5')).toBeUndefined()
  })
})

describe('CSV', () => {
  it('round-trips the list, including quotes, semicolons and missing prices', () => {
    const items = [
      item(1, {
        name: 'Beam "Pro"; 1000W',
        price: 5000.5,
        is_new: true,
        image: '/lista-precios/a.webp',
      }),
      item(2, { price: null, unit: 'por unidad' }),
    ]
    const { items: parsed, errors } = parsePriceListCsv(priceListToCsv(items))
    expect(errors).toEqual([])
    expect(parsed).toEqual(items.map(({ id: _id, ...rest }) => rest))
  })

  it('reports every bad row and never half-imports', () => {
    const csv =
      'sector;familia;nombre;precio;imagen\nLuces;Beam;A;mil;\n;Beam;B;10;\nLuces;Beam;C;10;http://x.test/a.jpg\n'
    const { errors } = parsePriceListCsv(csv)
    expect(errors).toHaveLength(3)
    expect(errors[0]).toMatch(/Fila 2/)
  })

  it('requires the main columns and accepts a BOM and comma separators', () => {
    expect(parsePriceListCsv('nombre;precio\nA;1').errors[0]).toMatch(/sector, familia/)
    const { items, errors } = parsePriceListCsv(
      '﻿sector,familia,nombre,precio\nLuces,Beam,A,"1.200,50"',
    )
    expect(errors).toEqual([])
    expect(items[0].price).toBe(1200.5)
  })
})

it('groups by saved sector order, keeping families in list order', () => {
  const sectors = groupPriceList(
    [
      item(1, { sector: 'Truss', family: 'Truss' }),
      item(2, { family: 'Wash' }),
      item(3, { family: 'Beam' }),
      item(4, { family: 'Wash' }),
      item(5, { sector: 'Sonido', family: 'Sonido' }),
    ],
    ['Iluminación', 'Truss'],
  )
  expect(sectors.map((sector) => sector.name)).toEqual(['Iluminación', 'Truss', 'Sonido'])
  expect(
    sectors[0].families.map((family) => [family.name, family.items.map((entry) => entry.id)]),
  ).toEqual([
    ['Wash', [2, 4]],
    ['Beam', [3]],
  ])
})

it('searches name, model and family without accents or case', () => {
  const items = [
    item(1, { name: 'Máquina de humo' }),
    item(2, { model: 'SPL-LED-1940' }),
    item(3, { family: 'Láser' }),
  ]
  expect(searchPriceList(items, 'MAQUINA').map((entry) => entry.id)).toEqual([1])
  expect(searchPriceList(items, '1940').map((entry) => entry.id)).toEqual([2])
  expect(searchPriceList(items, 'laser').map((entry) => entry.id)).toEqual([3])
})

it('links a price-list item to the site product with the same model, ignoring spacing and punctuation', () => {
  const index = siteProductIndex([{ model: 'SPL-LED-1940 IP' }])
  expect(siteModelFor({ model: 'spl-led-1940ip' }, index)).toBe('SPL-LED-1940 IP')
  expect(siteModelFor({ model: '' }, index)).toBeUndefined()
})

it('formats prices and dates for Argentina', () => {
  expect(formatPrice(5000)).toBe('US$ 5000'.replace('5000', (5000).toLocaleString('es-AR')))
  expect(formatPrice(null)).toBeNull()
  expect(formatUpdatedOn('2026-12-01')).toBe('01/12/2026')
})

it('reads rows pasted from a spreadsheet (tab-separated)', () => {
  const { items, errors } = parsePriceListCsv(
    'sector\tfamilia\tnombre\tprecio\nLuces\tBeam\tA; B\t1.500\n',
  )
  expect(errors).toEqual([])
  expect(items[0]).toMatchObject({ name: 'A; B', price: 1500 })
})

it('compares an upload with the current list', () => {
  const current = [
    item(1, { price: 100 }),
    item(2, { price: 200 }),
    item(3, { price: 300, unit: 'por unidad' }),
  ]
  const next = [
    item(1, { price: 100 }),
    item(2, { price: 250 }),
    item(3, { price: 300 }),
    item(4, {}),
  ]
  expect(comparePriceLists(current, next)).toEqual({
    changed: [{ name: 'Equipo 2', model: 'M-2', from: 200, to: 250 }],
    added: 2,
    removed: 1,
  })
})

it('pages through price-list image references beyond 1000 rows and rejects truncated counts', async () => {
  const rows = Array.from({ length: 1205 }, (_, i) => ({
    image: i % 500 === 0 ? `https://cdn.example/p-${i}.webp` : '',
  }))
  const makeStore = (reportedCount: number) => {
    const client: any = {
      from: () => ({
        select: () => ({
          order: () => ({
            range: (from: number, to: number) => {
              const res = Promise.resolve({
                data: rows.slice(from, to + 1),
                count: reportedCount,
                error: null,
              })
              return Object.assign(res, { returns: () => res })
            },
          }),
        }),
      }),
    }
    return createSupabasePriceListStore(client)
  }

  const complete = makeStore(1205)
  await expect(complete.loadItemImages()).resolves.toEqual([
    'https://cdn.example/p-0.webp',
    'https://cdn.example/p-500.webp',
    'https://cdn.example/p-1000.webp',
  ])

  const truncated = makeStore(1300)
  await expect(truncated.loadItemImages()).rejects.toThrow('verificar los archivos')
})

describe('link expiry', () => {
  const now = new Date('2026-12-04T15:00:00Z').getTime()
  const at = (hours: number) => new Date(now + hours * 3_600_000).toISOString()

  it('tells active, expired and switched-off links apart', () => {
    expect(linkStatus({ revoked_at: null, expires_at: null }, now)).toBe('active')
    expect(linkStatus({ revoked_at: null, expires_at: at(1) }, now)).toBe('active')
    expect(linkStatus({ revoked_at: null, expires_at: at(-1) }, now)).toBe('expired')
    expect(linkStatus({ revoked_at: at(-2), expires_at: at(-1) }, now)).toBe('revoked')
  })

  it('says when a link ends', () => {
    expect(describeExpiry(null, now)).toBeNull()
    expect(describeExpiry(at(3), now)).toBe('Vence hoy')
    expect(describeExpiry(at(30), now)).toBe('Vence mañana')
    expect(describeExpiry(at(7 * 24), now)).toBe('Vence en 7 días')
    expect(describeExpiry(at(-48), now)).toMatch(/^Venció el \d{2}\/\d{2}$/)
  })
})

const storeAnswering = (response: { data: unknown; error: { code: string } | null }) => {
  const calls: Array<[string, unknown]> = []
  const client: any = {
    rpc: async (name: string, args: unknown) => {
      calls.push([name, args])
      return response
    },
  }
  return { store: createSupabasePriceListStore(client), calls }
}

describe('createLink', () => {
  it('creates the link through the database function, with its duration', async () => {
    const link = {
      id: 'l1',
      token: 'tok',
      label: 'Cliente',
      created_at: '2026-12-04T15:00:00Z',
      revoked_at: null,
      expires_at: '2026-12-11T15:00:00Z',
      seller: 'juan',
    }
    const { store, calls } = storeAnswering({ data: link, error: null })
    await expect(store.createLink('  Cliente ', 7)).resolves.toEqual(link)
    expect(calls).toEqual([['create_price_list_link', { p_label: 'Cliente', p_days: 7 }]])
  })

  it('explains the daily limit', async () => {
    const { store } = storeAnswering({ data: null, error: { code: '54000' } })
    await expect(store.createLink('Cliente', 7)).rejects.toThrow('límite de links')
  })
})
