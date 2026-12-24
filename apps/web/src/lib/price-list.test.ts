import { describe, expect, it } from 'bun:test'
import {
  parsePriceListPayload,
  preparePriceListItem,
  PRICE_LIST_LIMITS,
  validatePriceListDraft,
} from '@sanyi/core/price-list'
import type { PriceListDraft, PriceListItem } from '@sanyi/core/price-list'
import {
  groupPriceList,
  parsePrice,
  parsePriceListCsv,
  priceListToCsv,
  searchPriceList,
  siteModelFor,
  siteProductIndex,
  formatPack,
  formatPricePer,
  comparePriceLists,
  describeExpiry,
  linkStatus,
} from './price-list'

const item = (id: number, fields: Partial<PriceListItem>): PriceListItem => ({
  id,
  sector: 'Iluminación',
  family: 'Beam',
  name: `Equipo ${id}`,
  model: `M-${id}`,
  price: 100,
  price_per: '',
  pack_type: '',
  pack_qty: null,
  pack_area: null,
  is_new: false,
  image: '',
  ...fields,
})

const draft = (fields: Partial<PriceListDraft> = {}): PriceListDraft => ({
  sector: 'Iluminación',
  family: 'Beam',
  name: 'Equipo',
  model: 'M-1',
  price: 100,
  price_per: '',
  pack_type: '',
  pack_qty: null,
  pack_area: null,
  is_new: false,
  image: '',
  ...fields,
})

describe('Parsing Price list amounts', () => {
  it.each([
    ['5000', 5000],
    ['5.000', 5000],
    ['5.000,50', 5000.5],
    ['1,250.5', 1250.5],
    ['US$ 1.250', 1250],
    ['12,5', 12.5],
    ['0.5', 0.5],
  ])('parses formatted price "%s"', (raw, value) => expect(parsePrice(raw)).toBe(value))
  it('treats blank or "Consultar" as unpriced and rejects invalid text or negative numbers', () => {
    expect(parsePrice('')).toBeNull()
    expect(parsePrice('Consultar')).toBeNull()
    expect(parsePrice('mil')).toBeUndefined()
    expect(parsePrice('-5')).toBeUndefined()
  })
})

describe('Importing and exporting Price list spreadsheets', () => {
  it('round-trips Price list items with quotes, semicolons, pack details, and missing prices', () => {
    const items = [
      item(1, {
        name: 'Beam "Pro"; 1000W',
        price: 5000.5,
        is_new: true,
        image: '/lista-precios/a.webp',
      }),
      item(2, { price: null, price_per: 'unit' }),
      item(3, { price_per: 'pack', pack_type: 'Flight case', pack_qty: 8, pack_area: 2.5 }),
    ]
    const { items: parsed, errors } = parsePriceListCsv(priceListToCsv(items))
    expect(errors).toEqual([])
    expect(parsed).toEqual(items.map(({ id: _id, ...rest }) => rest))
  })

  it('preserves multiline cells and embedded quotes while ignoring blank rows', () => {
    const csv =
      'sector;familia;nombre;precio\r\n' +
      ' ;\u00a0;""; \r\n' +
      ' Luces ; Beam ;Panel "Pro; ""Ñ""\r\nRGB" exterior;10\r' +
      'Luces;Beam;"Sin cierre; 100'
    expect(parsePriceListCsv(csv)).toEqual({
      items: [
        draft({ sector: 'Luces', name: 'Panel Pro; "Ñ"\r\nRGB exterior', model: '', price: 10 }),
        draft({ sector: 'Luces', name: 'Sin cierre; 100', model: '', price: null }),
      ],
      errors: [],
    })
  })

  it('enforces character limits by Unicode character and reports invalid rows in order', () => {
    const name = '💡'.repeat(PRICE_LIST_LIMITS.name - 1) + 'é'
    const csv =
      'sector;familia;nombre;precio;precio_por;embalaje;cantidad;m2;imagen\n' +
      `Luces;Beam; ${name} ;10;por Flíght case;Flight case;8;2,5;\n` +
      ' ; ; ; ; ; ; ; ; \n' +
      `;Beam;${name}💡;mil;otro;Caja;1,5;ocho;http://example.test/a.png`
    const { items, errors } = parsePriceListCsv(csv)
    expect(items[0]).toEqual(
      draft({
        sector: 'Luces',
        name,
        model: '',
        price: 10,
        price_per: 'pack',
        pack_type: 'Flight case',
        pack_qty: 8,
        pack_area: 2.5,
      }),
    )
    expect(errors).toEqual([
      'Fila 3: el precio "mil" no es un número.',
      'Fila 3: precio_por "otro" debe ser unidad, embalaje, kit o vacío.',
      'Fila 3: la cantidad "1,5" debe ser un número entero mayor a 0.',
      'Fila 3: los m2 "ocho" deben ser un número mayor a 0.',
      'Fila 3: sector, familia y nombre son obligatorios.',
      'Fila 3: nombre supera los 160 caracteres.',
      'Fila 3: la imagen debe ser una URL https o una ruta del sitio.',
    ])
  })

  it('requires core columns and accepts Excel UTF-8 BOM and comma-separated files', () => {
    expect(parsePriceListCsv('nombre;precio\nA;1').errors[0]).toMatch(/sector, familia/)
    const { items, errors } = parsePriceListCsv(
      '﻿sector,familia,nombre,precio\nLuces,Beam,A,"1.200,50"',
    )
    expect(errors).toEqual([])
    expect(items[0].price).toBe(1200.5)
  })
})

it('groups Price list items by saved sector order while preserving family order', () => {
  const sectors = groupPriceList(
    [
      item(1, { sector: 'Truss', family: 'Truss' }),
      item(2, { family: 'Wash' }),
      item(3, { family: 'Beam' }),
      item(4, { family: 'Wash' }),
      item(5, { sector: 'Sonido', family: 'Sonido' }),
      item(6, { sector: 'Accesorios' }),
    ],
    ['Iluminación', 'Truss', 'Iluminación'],
  )
  expect(sectors.map((sector) => sector.name)).toEqual([
    'Iluminación',
    'Truss',
    'Sonido',
    'Accesorios',
  ])
  expect(
    sectors[0].families.map((family) => [family.name, family.items.map((entry) => entry.id)]),
  ).toEqual([
    ['Wash', [2, 4]],
    ['Beam', [3]],
  ])
})

it('searches Price list items by name, model, and family ignoring accents and case', () => {
  const items = [
    item(1, { name: 'Máquina de humo' }),
    item(2, { model: 'SPL-LED-1940' }),
    item(3, { family: 'Láser' }),
  ]
  expect(searchPriceList(items, 'MAQUINA').map((entry) => entry.id)).toEqual([1])
  expect(searchPriceList(items, '1940').map((entry) => entry.id)).toEqual([2])
  expect(searchPriceList(items, 'laser').map((entry) => entry.id)).toEqual([3])
})

it('updates Price list search results immediately when an item changes in place', () => {
  const entry = item(1, { name: 'Láser', model: 'RGB', family: 'Wash' })
  expect(searchPriceList([entry], '  LASER rgb  ')).toEqual([entry])

  entry.name = 'Cabezal'
  expect(searchPriceList([entry], 'laser')).toEqual([])
  entry.model = 'LED'
  expect(searchPriceList([entry], 'rgb')).toEqual([])
  entry.family = 'Móvil'
  expect(searchPriceList([entry], 'wash')).toEqual([])
  expect(searchPriceList([entry], 'led movil')).toEqual([entry])
})

it('links Price list items to catalog Products by normalized model and updates when edited', () => {
  const index = siteProductIndex([{ model: 'SPL-LED-1940 IP' }, { model: 'Móvil 2' }])
  const entry = { model: 'spl-led-1940ip' }
  expect(siteModelFor(entry, new Map())).toBeUndefined()
  expect(siteModelFor(entry, index)).toBe('SPL-LED-1940 IP')
  entry.model = 'MOVIL-2'
  expect(siteModelFor(entry, index)).toBe('Móvil 2')
  entry.model = '---'
  expect(siteModelFor(entry, index)).toBeUndefined()
  entry.model = ''
  expect(siteModelFor(entry, index)).toBeUndefined()
})

it('imports tab-separated rows pasted directly from a spreadsheet', () => {
  const { items, errors } = parsePriceListCsv(
    'sector\tfamilia\tnombre\tprecio\nLuces\tBeam\tA; B\t1.500\n',
  )
  expect(errors).toEqual([])
  expect(items[0]).toMatchObject({ name: 'A; B', price: 1500 })
})

it('summarizes price changes, additions, and removals against the current Price list', () => {
  const current = [
    item(1, { price: 100 }),
    item(2, { price: 200 }),
    item(3, { price: 300, price_per: 'unit' }),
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

describe('Price-list link expiration', () => {
  const now = new Date('2026-12-04T15:00:00Z').getTime()
  const at = (hours: number) => new Date(now + hours * 3_600_000).toISOString()

  it('distinguishes active, expired, and manually revoked Price-list links', () => {
    expect(linkStatus({ invalidated: false, revoked_at: null, expires_at: null }, now)).toBe(
      'active',
    )
    expect(linkStatus({ invalidated: false, revoked_at: null, expires_at: at(1) }, now)).toBe(
      'active',
    )
    expect(linkStatus({ invalidated: false, revoked_at: null, expires_at: at(-1) }, now)).toBe(
      'expired',
    )
    expect(linkStatus({ invalidated: false, revoked_at: at(-2), expires_at: at(-1) }, now)).toBe(
      'revoked',
    )
  })

  it('describes when a Price-list link expires in human-readable Spanish', () => {
    expect(describeExpiry(null, now)).toBeNull()
    expect(describeExpiry(at(3), now)).toBe('Vence hoy')
    expect(describeExpiry(at(30), now)).toBe('Vence mañana')
    expect(describeExpiry(at(7 * 24), now)).toBe('Vence en 7 días')
    expect(describeExpiry(at(-48), now)).toMatch(/^Venció el \d{2}\/\d{2}$/)
  })
})

describe('Reading a Price list response', () => {
  it('keeps valid Price list rows in order and ignores malformed or inherited fields', () => {
    const inheritedId: unknown = Object.create({ id: 10 })
    const itemWithInheritedFields = Object.setPrototypeOf(
      { id: 2, price: '', price_per: 'invalid', pack_qty: '0', pack_area: 'bad', is_new: 1 },
      { sector: 'Inherited', family: 'Inherited', image: 'inherited.webp' },
    )
    Object.defineProperty(itemWithInheritedFields, 'model', { value: 'M2' })
    const payload = {
      updated_on: '2026-01-01',
      sectors: ['Audio', null, 'Video'],
      items: [
        inheritedId,
        {
          id: 1,
          sector: 'Audio',
          family: 'Parlantes',
          name: 'Equipo',
          model: 42,
          price: '12.5',
          price_per: 'pack',
          pack_type: 'Caja',
          pack_qty: 2,
          pack_area: null,
          is_new: false,
          image: '/equipo.webp',
        },
        null,
        { id: '3' },
        itemWithInheritedFields,
      ],
    }

    expect(parsePriceListPayload(payload)).toEqual({
      updated_on: '2026-01-01',
      sectors: ['Audio', 'Video'],
      items: [
        {
          id: 1,
          sector: 'Audio',
          family: 'Parlantes',
          name: 'Equipo',
          model: '',
          price: 12.5,
          price_per: 'pack',
          pack_type: 'Caja',
          pack_qty: 2,
          pack_area: null,
          is_new: false,
          image: '/equipo.webp',
        },
        {
          id: 2,
          sector: '',
          family: '',
          name: '',
          model: 'M2',
          price: null,
          price_per: '',
          pack_type: '',
          pack_qty: 0,
          pack_area: Number.NaN,
          is_new: true,
          image: '',
        },
      ],
    })
  })

  it('applies safe defaults when Price list response fields are missing', () => {
    const inheritedPayload: unknown = Object.create({
      updated_on: '2026-01-01',
      sectors: ['Audio'],
      items: [{ id: 1 }],
    })
    expect(parsePriceListPayload(inheritedPayload)).toEqual({
      updated_on: null,
      sectors: [],
      items: [],
    })
  })
})

describe('Price list packaging and pricing units', () => {
  const pack = { pack_type: 'Flight case', pack_qty: 2, pack_area: null }

  it('formats packaging details and pricing units for clients', () => {
    expect(formatPack(pack)).toBe('Flight case · 2 u.')
    expect(formatPack({ ...pack, pack_qty: 8, pack_area: 2.5 })).toBe('Flight case · 8 u. · 2,5 m²')
    expect(formatPack({ pack_type: '', pack_qty: null, pack_area: null })).toBe('')
    expect(formatPricePer({ ...pack, price_per: 'pack' })).toBe('por flight case de 2 u.')
    expect(formatPricePer({ ...pack, price_per: 'unit' })).toBe('por unidad')
    expect(formatPricePer({ ...pack, price_per: 'kit' })).toBe('por kit')
    expect(formatPricePer({ ...pack, price_per: '' })).toBe('')
  })

  it('imports legacy spreadsheets that used combined unit and packaging columns', () => {
    const { items, errors } = parsePriceListCsv(
      [
        'sector;familia;nombre;precio;unidad;embalaje',
        'Luces;Beam;A;10;por flight case de 2 u.;Flight case · 2 u.',
        'Luces;Beam;B;10;por unidad;Caja · 4 u.',
        'Luces;Piso;C;10;por flight case de 8 u.;Flight case · 8 u. · 2 m²',
        'Luces;Beam;D;10;;',
      ].join('\n'),
    )
    expect(errors).toEqual([])
    expect(
      items.map(({ price_per, pack_type, pack_qty, pack_area }) => [
        price_per,
        pack_type,
        pack_qty,
        pack_area,
      ]),
    ).toEqual([
      ['pack', 'Flight case', 2, null],
      ['unit', 'Caja', 4, null],
      ['pack', 'Flight case', 8, 2],
      ['', '', null, null],
    ])
  })

  it('rejects unreadable pricing units, pack quantities, or areas during import', () => {
    const { errors } = parsePriceListCsv(
      [
        'sector;familia;nombre;precio;precio_por;embalaje;cantidad;m2',
        'Luces;Beam;A;10;docena;Caja;2;',
        'Luces;Beam;B;10;embalaje;Caja;dos;',
        'Luces;Beam;C;10;embalaje;Caja;;',
        'Luces;Beam;D;10;unidad;Caja;2;mucho',
      ].join('\n'),
    )
    expect(errors).toEqual([
      expect.stringMatching(/Fila 2: precio_por/),
      expect.stringMatching(/Fila 3: la cantidad/),
      expect.stringMatching(/Fila 3: .*falta la cantidad/),
      expect.stringMatching(/Fila 4: .*falta la cantidad/),
      expect.stringMatching(/Fila 5: los m2/),
    ])
  })
})

describe('Validating Price list item edits', () => {
  it('trims whitespace from Price list item fields before saving', () => {
    expect(
      preparePriceListItem(
        draft({
          sector: ' Luces ',
          family: ' Beam ',
          name: ' Equipo ',
          model: ' M-1 ',
          pack_type: ' Caja ',
          image: ' https://cdn.test/a.webp ',
        }),
      ),
    ).toEqual(
      draft({
        sector: 'Luces',
        family: 'Beam',
        name: 'Equipo',
        model: 'M-1',
        pack_type: 'Caja',
        image: 'https://cdn.test/a.webp',
      }),
    )
  })

  it('requires sector, family, and name and enforces field length limits', () => {
    expect(validatePriceListDraft(draft({ sector: '  ' }))).toEqual([
      'sector, familia y nombre son obligatorios.',
    ])
    expect(validatePriceListDraft(draft({ name: 'x'.repeat(PRICE_LIST_LIMITS.name + 1) }))).toEqual(
      [`nombre supera los ${PRICE_LIST_LIMITS.name} caracteres.`],
    )
  })

  it('requires a pack quantity for pack pricing and validates quantity, area, and image URLs', () => {
    expect(validatePriceListDraft(draft({ price_per: 'pack', pack_qty: null }))).toEqual([
      'el precio es por embalaje pero falta la cantidad.',
    ])
    expect(validatePriceListDraft(draft({ pack_qty: 0 }))).toEqual([
      `la cantidad debe ser un número entero entre 1 y ${PRICE_LIST_LIMITS.packQty}.`,
    ])
    expect(validatePriceListDraft(draft({ pack_qty: 1.5 }))).toEqual([
      `la cantidad debe ser un número entero entre 1 y ${PRICE_LIST_LIMITS.packQty}.`,
    ])
    expect(validatePriceListDraft(draft({ pack_area: 0 }))).toEqual([
      'los m2 deben ser un número mayor a 0.',
    ])
    expect(validatePriceListDraft(draft({ image: 'http://x.test/a.jpg' }))).toEqual([
      'la imagen debe ser una URL https o una ruta del sitio.',
    ])
  })

  it('rejects negative prices and incomplete drafts before saving', () => {
    expect(validatePriceListDraft(draft({ price: -1 }))).toEqual([
      'el precio debe ser un número mayor o igual a 0.',
    ])
    expect(() => preparePriceListItem(draft({ sector: '' }))).toThrow(
      'sector, familia y nombre son obligatorios.',
    )
  })
})

describe('Limiting Price list spreadsheets', () => {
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

    // 60 supplementary Unicode code points count as 60 characters.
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
