import { describe, expect, it } from 'bun:test'
import {
  groupPriceList,
  parsePrice,
  parsePriceListCsv,
  priceListToCsv,
  searchPriceList,
  siteModelFor,
  siteProductIndex,
  formatPack,
  formatDecimal,
  formatPrice,
  formatPricePer,
  formatUpdatedOn,
  comparePriceLists,
  createSupabasePriceListStore,
  describeExpiry,
  linkStatus,
  preparePriceListItem,
  PRICE_LIST_LIMITS,
  validatePriceListDraft,
} from './price-list'
import type { PriceListDraft, PriceListItem } from './price-list'
import { createMemoryTrackingSession } from './site-metrics'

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
      item(2, { price: null, price_per: 'unit' }),
      item(3, { price_per: 'pack', pack_type: 'Flight case', pack_qty: 8, pack_area: 2.5 }),
    ]
    const { items: parsed, errors } = parsePriceListCsv(priceListToCsv(items))
    expect(errors).toEqual([])
    expect(parsed).toEqual(items.map(({ id: _id, ...rest }) => rest))
  })

  it('preserves multiline cells and embedded quotes while skipping blank rows', () => {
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

  it('counts Unicode code points and preserves error order for invalid rows', () => {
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

it('refreshes cached search text when the same item changes', () => {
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

it('links normalized models and refreshes the key when the model changes', () => {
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

  it('says when a link ends', () => {
    expect(describeExpiry(null, now)).toBeNull()
    expect(describeExpiry(at(3), now)).toBe('Vence hoy')
    expect(describeExpiry(at(30), now)).toBe('Vence mañana')
    expect(describeExpiry(at(7 * 24), now)).toBe('Vence en 7 días')
    expect(describeExpiry(at(-48), now)).toMatch(/^Venció el \d{2}\/\d{2}$/)
  })
})

const storeAnswering = (
  response: { data: unknown; error: { code: string } | null },
  session = createMemoryTrackingSession(),
) => {
  const calls: Array<[string, unknown]> = []
  const client: any = {
    rpc: async (name: string, args: unknown) => {
      calls.push([name, args])
      return response
    },
  }
  return { store: createSupabasePriceListStore(client, session), calls, session }
}

describe('loadByToken', () => {
  const list = { updated_on: '2026-12-01', sectors: ['Luces'], items: [] }

  it('counts the visit with the session visitor and remembers the link', async () => {
    const session = createMemoryTrackingSession({ visitorId: 'visitor-1' })
    const { store, calls } = storeAnswering({ data: list, error: null }, session)

    await expect(store.loadByToken('tok')).resolves.toEqual(list)

    expect(calls).toEqual([['get_price_list', { p_token: 'tok', p_session: 'visitor-1' }]])
    expect(session.rememberedPriceLink()).toBe('tok')
  })

  it('sends no session and remembers nothing from an automated browser', async () => {
    const session = createMemoryTrackingSession({ visitorId: null })
    const { store, calls } = storeAnswering({ data: list, error: null }, session)

    await store.loadByToken('tok')

    expect(calls).toEqual([['get_price_list', { p_token: 'tok', p_session: null }]])
    expect(session.rememberedPriceLink()).toBeNull()
  })

  it('does not remember a token for an unknown or revoked link', async () => {
    const { store, session } = storeAnswering({ data: null, error: null })

    await expect(store.loadByToken('nope')).resolves.toBeNull()

    expect(session.rememberedPriceLink()).toBeNull()
  })

  it('fails loudly and remembers nothing when the read fails', async () => {
    const { store, session } = storeAnswering({ data: null, error: { code: 'offline' } })

    await expect(store.loadByToken('tok')).rejects.toThrow('No se pudo cargar la lista de precios')

    expect(session.rememberedPriceLink()).toBeNull()
  })

  it('keeps valid rows in order and coerces only own fields', async () => {
    const inheritedId: unknown = Object.create({ id: 10 })
    const itemWithInheritedFields = Object.setPrototypeOf(
      { id: 2, price: '', price_per: 'invalid', pack_qty: '0', pack_area: 'bad', is_new: 1 },
      { sector: 'Inherited', family: 'Inherited', image: 'inherited.webp' },
    )
    Object.defineProperty(itemWithInheritedFields, 'model', { value: 'M2' })
    const { store } = storeAnswering({
      error: null,
      data: {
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
      },
    })

    await expect(store.loadByToken('tok')).resolves.toEqual({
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

  it('defaults missing payload fields', async () => {
    const inheritedPayload: unknown = Object.create({
      updated_on: '2026-01-01',
      sectors: ['Audio'],
      items: [{ id: 1 }],
    })
    const { store } = storeAnswering({ error: null, data: inheritedPayload })
    await expect(store.loadByToken('tok')).resolves.toEqual({
      updated_on: null,
      sectors: [],
      items: [],
    })
  })
})

describe('createLink', () => {
  it('creates the link through the database function, with its duration', async () => {
    const link = {
      id: 'l1',
      token: 'tok',
      label: 'Cliente',
      created_at: '2026-12-04T15:00:00Z',
      revoked_at: null,
      invalidated: false,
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

describe('pack and price per', () => {
  const pack = { pack_type: 'Flight case', pack_qty: 2, pack_area: null }

  it('writes what the client reads', () => {
    expect(formatPack(pack)).toBe('Flight case · 2 u.')
    expect(formatPack({ ...pack, pack_qty: 8, pack_area: 2.5 })).toBe('Flight case · 8 u. · 2,5 m²')
    expect(formatPack({ pack_type: '', pack_qty: null, pack_area: null })).toBe('')
    expect(formatPricePer({ ...pack, price_per: 'pack' })).toBe('por flight case de 2 u.')
    expect(formatPricePer({ ...pack, price_per: 'unit' })).toBe('por unidad')
    expect(formatPricePer({ ...pack, price_per: 'kit' })).toBe('por kit')
    expect(formatPricePer({ ...pack, price_per: '' })).toBe('')
  })

  it('reads a sheet saved with the old unidad and embalaje text', () => {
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

  it('rejects a price per, quantity or area it cannot read', () => {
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

describe('price-list item rules', () => {
  it('trims the fields it stores', () => {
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

  it('requires sector, family and name, and enforces the length limits', () => {
    expect(validatePriceListDraft(draft({ sector: '  ' }))).toEqual([
      'sector, familia y nombre son obligatorios.',
    ])
    expect(validatePriceListDraft(draft({ name: 'x'.repeat(PRICE_LIST_LIMITS.name + 1) }))).toEqual(
      [`nombre supera los ${PRICE_LIST_LIMITS.name} caracteres.`],
    )
  })

  it('requires a quantity for a pack price and checks quantity, area and image values', () => {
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

  it('rejects values that cannot reach the database', () => {
    expect(validatePriceListDraft(draft({ price: -1 }))).toEqual([
      'el precio debe ser un número mayor o igual a 0.',
    ])
    expect(() => preparePriceListItem(draft({ sector: '' }))).toThrow(
      'sector, familia y nombre son obligatorios.',
    )
  })
})

it('formats compact decimals the way the admin writes them', () => {
  expect(formatDecimal(2.5)).toBe('2,5')
  expect(formatDecimal(1200)).toBe('1200')
  expect(formatDecimal(null)).toBe('')
})
