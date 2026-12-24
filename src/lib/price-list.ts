import { PACK_TYPES, PRICE_LIST_LIMITS, priceListItemProblems } from '@sanyi/core/price-list'
import type {
  PriceList,
  PriceListDraft,
  PriceListItem,
  PriceListLink,
  PricePer,
} from '@sanyi/core/price-list'

export type LinkStatus = 'active' | 'expired' | 'revoked'

export function linkStatus(
  link: Pick<PriceListLink, 'revoked_at' | 'expires_at' | 'invalidated'>,
  now: number = Date.now(),
): LinkStatus {
  if (link.revoked_at || link.invalidated) {
    return 'revoked'
  }
  return link.expires_at && new Date(link.expires_at).getTime() <= now ? 'expired' : 'active'
}

const DAY_MS = 86_400_000
const pad = (value: number) => String(value).padStart(2, '0')
const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

/** "Vence hoy", "Vence en 3 días", "Venció el 12/05", or null for a link that never expires. */
export function describeExpiry(expiresAt: string | null, now: number = Date.now()): string | null {
  if (!expiresAt) {
    return null
  }
  const end = new Date(expiresAt)
  if (end.getTime() <= now) {
    return `Venció el ${pad(end.getDate())}/${pad(end.getMonth() + 1)}`
  }
  // Calendar days, so a 7-day link reads "Vence en 7 días" until midnight.
  const days = Math.round((startOfDay(end) - startOfDay(new Date(now))) / DAY_MS)
  if (days === 0) {
    return 'Vence hoy'
  }
  return days === 1 ? 'Vence mañana' : `Vence en ${days} días`
}

export interface PriceListSector {
  name: string
  families: Array<{ name: string; items: Array<PriceListItem> }>
  items: Array<PriceListItem>
}

/** Sectors with many families open on a family picker instead of one long page. */
export const FAMILY_PICKER_MIN = 5

function fold(text: string): string {
  if (/^\p{ASCII}*$/u.test(text)) {
    return text.toLowerCase()
  }
  return text
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

export function slug(text: string): string {
  return fold(text)
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '')
}

const decimalFormat = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 })

export function formatPrice(price: number | null): string | null {
  return price === null ? null : `US$ ${decimalFormat.format(price)}`
}

type Pack = Pick<PriceListItem, 'pack_type' | 'pack_qty' | 'pack_area'>

/** "Flight case · 8 u. · 2 m²", or '' when the item has no pack. */
export function formatPack(item: Pack): string {
  return [
    item.pack_type.trim(),
    item.pack_qty ? `${item.pack_qty} u.` : '',
    item.pack_area ? `${decimalFormat.format(item.pack_area)} m²` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** "por unidad", "por flight case de 2 u.", "por kit", or '' when unsaid. */
export function formatPricePer(item: Pack & Pick<PriceListItem, 'price_per'>): string {
  switch (item.price_per) {
    case 'unit':
      return 'por unidad'
    case 'kit':
      return 'por kit'
    case 'pack': {
      const type = item.pack_type.trim().toLowerCase() || 'embalaje'
      return `por ${type}${item.pack_qty ? ` de ${item.pack_qty} u.` : ''}`
    }
    default:
      return ''
  }
}

/** Reads "Flight case · 8 u. · 2 m²" (the old free-text pack); undefined when it does not fit. */
function parsePack(raw: string): Pack | undefined {
  const parts = raw
    .split(/[·|]/)
    .map((part) => part.trim())
    .filter(Boolean)
  const pack: Pack = { pack_type: '', pack_qty: null, pack_area: null }
  for (const [index, part] of parts.entries()) {
    const qty = part.match(/^(\d+)\s*(u\.?|unidades?)$/i)
    const m2 = part.match(/^(\d+(?:[.,]\d+)?)\s*m(²|2)$/i)
    if (qty && pack.pack_qty === null) {
      pack.pack_qty = Number(qty[1])
    } else if (m2 && pack.pack_area === null) {
      pack.pack_area = Number(m2[1].replace(',', '.'))
    } else if (index === 0 && !/\d/.test(part)) {
      pack.pack_type = part
    } else {
      return undefined
    }
  }
  return pack
}

const FOLDED_PACK_TYPES = new Set(PACK_TYPES.map(fold))

/** Reads "unidad", "embalaje", "kit", and the old "por flight case de 2 u." text. */
function parsePricePer(raw: string): PricePer | undefined {
  const text = fold(raw.trim()).replace(/^por\s+/, '')
  if (!text) {
    return ''
  }
  if (/^(unidad|u\.?|unit)$/.test(text)) {
    return 'unit'
  }
  if (/^kit$/.test(text)) {
    return 'kit'
  }
  if (/^(embalaje|pack|bulto)$/.test(text) || /\bde \d+ u\.?$/.test(text)) {
    return 'pack'
  }
  if (FOLDED_PACK_TYPES.has(text)) {
    return 'pack'
  }
  return undefined
}

export function formatUpdatedOn(date: string | null): string | null {
  const match = date?.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : null
}

/**
 * Groups items by sector, then family, keeping list order. Sectors follow the
 * saved order; any sector missing from it goes last, in order of appearance.
 */
export function groupPriceList(
  items: ReadonlyArray<PriceListItem>,
  sectorOrder: ReadonlyArray<string> = [],
): Array<PriceListSector> {
  const sectors = new Map<
    string,
    { sector: PriceListSector; families: Map<string, PriceListSector['families'][number]> }
  >()
  for (const item of items) {
    let group = sectors.get(item.sector)
    if (!group) {
      group = {
        sector: { name: item.sector, families: [], items: [] },
        families: new Map(),
      }
      sectors.set(item.sector, group)
    }
    group.sector.items.push(item)
    let family = group.families.get(item.family)
    if (!family) {
      family = { name: item.family, items: [] }
      group.families.set(item.family, family)
      group.sector.families.push(family)
    }
    family.items.push(item)
  }
  const ranks = new Map<string, number>()
  sectorOrder.forEach((name, index) => {
    if (!ranks.has(name)) {
      ranks.set(name, index)
    }
  })
  const rank = (name: string) => ranks.get(name) ?? sectorOrder.length
  return Array.from(sectors.values(), ({ sector }) => sector).sort(
    (a, b) => rank(a.name) - rank(b.name),
  )
}

const searchText = new WeakMap<
  PriceListItem,
  Pick<PriceListItem, 'name' | 'model' | 'family'> & { folded: string }
>()

/** Items whose name, model or family contains the text, accent- and case-insensitive. */
export function searchPriceList(
  items: ReadonlyArray<PriceListItem>,
  text: string,
): Array<PriceListItem> {
  const needle = fold(text.trim())
  if (!needle) {
    return items.slice()
  }
  return items.filter((item) => {
    const { name, model, family } = item
    const cached = searchText.get(item)
    if (cached?.name === name && cached.model === model && cached.family === family) {
      return cached.folded.includes(needle)
    }
    const folded = fold(`${name} ${model} ${family}`)
    searchText.set(item, { name, model, family, folded })
    return folded.includes(needle)
  })
}

function modelKey(model: string): string {
  return fold(model).replaceAll(/[^a-z0-9]/g, '')
}

/** Site products by normalized model, so a price-list item can link to its page on the site. */
export function siteProductIndex(products: ReadonlyArray<{ model: string }>): Map<string, string> {
  const index = new Map<string, string>()
  for (const product of products) {
    const key = modelKey(product.model)
    if (key && !index.has(key)) {
      index.set(key, product.model)
    }
  }
  return index
}

type ModeledItem = Pick<PriceListItem, 'model'>

const itemModelKeys = new WeakMap<ModeledItem, { model: string; key: string }>()

export function siteModelFor(
  item: ModeledItem,
  index: ReadonlyMap<string, string>,
): string | undefined {
  if (index.size === 0 || !item.model) {
    return undefined
  }
  const { model } = item
  const cached = itemModelKeys.get(item)
  if (cached?.model === model) {
    return cached.key ? index.get(cached.key) : undefined
  }
  const key = modelKey(model)
  itemModelKeys.set(item, { model, key })
  return key ? index.get(key) : undefined
}

// CSV ------------------------------------------------------------------------
// Semicolon-separated so it opens in a Spanish-locale spreadsheet without a wizard.

const CSV_COLUMNS = [
  'sector',
  'familia',
  'nombre',
  'modelo',
  'precio',
  'precio_por',
  'embalaje',
  'cantidad',
  'm2',
  'nuevo',
  'imagen',
] as const

const PRICE_PER_CSV: Record<PricePer, string> = {
  '': '',
  unit: 'unidad',
  pack: 'embalaje',
  kit: 'kit',
}

/** Decimal text for the CSV and the admin fields: "2,5"; blank for no value. */
export function formatDecimal(value: number | null): string {
  return value === null ? '' : String(value).replace('.', ',')
}

function csvCell(value: string): string {
  return /[";\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
}

export function priceListToCsv(items: ReadonlyArray<PriceListDraft>): string {
  const rows = items.map((item) =>
    [
      item.sector,
      item.family,
      item.name,
      item.model,
      formatDecimal(item.price),
      PRICE_PER_CSV[item.price_per],
      item.pack_type,
      item.pack_qty === null ? '' : String(item.pack_qty),
      formatDecimal(item.pack_area),
      item.is_new ? 'si' : '',
      item.image,
    ]
      .map(csvCell)
      .join(';'),
  )
  return [CSV_COLUMNS.join(';'), ...rows].join('\r\n') + '\r\n'
}

function parseCsvRows(text: string): Array<Array<string>> {
  const rows: Array<Array<string>> = []
  // Pasted from Excel or Sheets: tabs. Spanish-locale CSV: semicolons. Otherwise commas.
  const firstLine = text.split(/\r?\n/, 1)[0]
  const delimiter = firstLine.includes('\t') ? '\t' : firstLine.includes(';') ? ';' : ','
  const rowBoundary = /["\r\n]/g
  const cellBoundary =
    delimiter === '\t' ? /["\t\r\n]/g : delimiter === ';' ? /[";\r\n]/g : /[",\r\n]/g
  const quote = /"/g
  let start = 0
  while (start < text.length) {
    rowBoundary.lastIndex = start
    const boundary = rowBoundary.exec(text)
    let row: Array<string>
    if (boundary?.[0] !== '"') {
      const end = boundary?.index ?? text.length
      row = text.slice(start, end).split(delimiter)
      start = end
    } else {
      row = []
      let cell = ''
      // Scan between structural characters, preserving quotes even in the middle of a cell.
      while (true) {
        cellBoundary.lastIndex = start
        const boundary = cellBoundary.exec(text)
        if (!boundary) {
          cell += text.slice(start)
          start = text.length
          row.push(cell)
          break
        }
        cell += text.slice(start, boundary.index)
        start = boundary.index
        if (boundary[0] === delimiter) {
          row.push(cell)
          cell = ''
          start++
        } else if (boundary[0] === '"') {
          quote.lastIndex = start + 1
          let closing = quote.exec(text)
          while (closing && text[quote.lastIndex] === '"') {
            quote.lastIndex++
            closing = quote.exec(text)
          }
          const end = closing?.index ?? text.length
          cell += text.slice(start + 1, end).replaceAll('""', '"')
          start = closing ? end + 1 : end
        } else {
          row.push(cell)
          break
        }
      }
    }
    if (row.some((value) => value.trim())) {
      rows.push(row)
    }
    if (text[start] === '\r' && text[start + 1] === '\n') {
      start += 2
    } else {
      start++
    }
  }
  return rows
}

/** "5000", "5.000", "5.000,50", "US$ 1,250.5" → number; blank or "consultar" → null. */
export function parsePrice(raw: string): number | null | undefined {
  let text = raw.replaceAll(/us\$|u\$s|usd|\$/gi, '').replaceAll(/\s/g, '')
  if (!text || /^consultar$/i.test(text)) {
    return null
  }
  const comma = text.lastIndexOf(',')
  const dot = text.lastIndexOf('.')
  if (comma > dot) {
    text = text.replaceAll('.', '').replace(',', '.')
  } else if (dot > comma && comma >= 0) {
    text = text.replaceAll(',', '')
  } else if (dot >= 0 && /^\d{1,3}(\.\d{3})+$/.test(text)) {
    text = text.replaceAll('.', '')
  }
  const value = Number(text)
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : undefined
}

export interface CsvImport {
  items: Array<PriceListDraft>
  errors: Array<string>
}

/** Reads the admin CSV. Every row is checked; any error blocks the import. */
export function parsePriceListCsv(text: string): CsvImport {
  const rows = parseCsvRows(text.replace(/^\uFEFF/, ''))
  const errors: Array<string> = []
  if (!rows.length) {
    return { items: [], errors: ['El archivo está vacío.'] }
  }
  const header = rows[0].map((cell) => fold(cell.trim()))
  const sectorCol = header.indexOf('sector')
  const familyCol = header.indexOf('familia')
  const nameCol = header.indexOf('nombre')
  const modelCol = header.indexOf('modelo')
  const priceCol = header.indexOf('precio')
  const pricePerCol = header.indexOf('precio_por')
  const packCol = header.indexOf('embalaje')
  const qtyCol = header.indexOf('cantidad')
  const areaCol = header.indexOf('m2')
  const newCol = header.indexOf('nuevo')
  const imageCol = header.indexOf('imagen')
  // Sheets saved before price_per: "unidad" held "por flight case de 2 u.".
  const pricePerIndex = pricePerCol < 0 ? header.indexOf('unidad') : pricePerCol
  const legacyPack = qtyCol < 0
  const missing = [
    ['sector', sectorCol],
    ['familia', familyCol],
    ['nombre', nameCol],
    ['precio', priceCol],
  ].flatMap(([name, index]) => (index === -1 ? [name] : []))
  if (missing.length) {
    return { items: [], errors: [`Faltan columnas: ${missing.join(', ')}.`] }
  }
  const items: Array<PriceListDraft> = []
  if (rows.length - 1 > PRICE_LIST_LIMITS.maxItems) {
    errors.push(`La lista no puede tener más de ${PRICE_LIST_LIMITS.maxItems} equipos.`)
  }
  // Repeated price text and pack labels are common in a price list. Bound the
  // caches so an oversized CSV with unique values cannot grow them indefinitely.
  const priceValues = new Map<string, ReturnType<typeof parsePrice>>()
  const pricePerValues = new Map<string, ReturnType<typeof parsePricePer>>()
  const readPrice = (raw: string) => {
    const cached = priceValues.get(raw)
    if (cached !== undefined || priceValues.has(raw)) {
      return cached
    }
    const value = parsePrice(raw)
    if (priceValues.size < 256) {
      priceValues.set(raw, value)
    }
    return value
  }
  for (let index = 1; index < rows.length; index++) {
    const cells = rows[index]
    const line = index + 1
    const get = (col: number) => (cells[col] ?? '').trim()
    const priceText = get(priceCol)
    const price = readPrice(priceText)
    const image = get(imageCol)
    const pricePerText = get(pricePerIndex)
    let pricePer = pricePerValues.get(pricePerText)
    if (pricePer === undefined) {
      pricePer = parsePricePer(pricePerText)
      if (pricePer !== undefined && pricePerValues.size < 256) {
        pricePerValues.set(pricePerText, pricePer)
      }
    }
    const qtyText = get(qtyCol)
    const qty = /^\d+$/.test(qtyText) ? Number(qtyText) : undefined
    const areaText = get(areaCol)
    const packArea = areaText ? readPrice(areaText) : null
    const pack = legacyPack
      ? parsePack(get(packCol))
      : { pack_type: get(packCol), pack_qty: qty ?? null, pack_area: packArea ?? null }
    const draft: PriceListDraft = {
      sector: get(sectorCol),
      family: get(familyCol),
      name: get(nameCol),
      model: get(modelCol),
      price: price ?? null,
      price_per: pricePer ?? '',
      pack_type: pack?.pack_type ?? '',
      pack_qty: pack?.pack_qty ?? null,
      pack_area: pack?.pack_area ?? null,
      is_new: /^(si|sí|s|1|x|true|nuevo)$/i.test(get(newCol)),
      image,
    }
    if (price === undefined) {
      errors.push(`Fila ${line}: el precio "${priceText}" no es un número.`)
    }
    if (pricePer === undefined) {
      errors.push(
        `Fila ${line}: precio_por "${pricePerText}" debe ser unidad, embalaje, kit o vacío.`,
      )
    }
    if (!pack) {
      errors.push(`Fila ${line}: no se entiende el embalaje "${get(packCol)}".`)
    }
    if (!legacyPack && qtyText && qty === undefined) {
      errors.push(`Fila ${line}: la cantidad "${qtyText}" debe ser un número entero mayor a 0.`)
    }
    if (packArea === undefined) {
      errors.push(`Fila ${line}: los m2 "${areaText}" deben ser un número mayor a 0.`)
    }
    for (const problem of priceListItemProblems(draft)) {
      errors.push(`Fila ${line}: ${problem}`)
    }
    items.push(draft)
  }
  if (!items.length) {
    errors.push('El archivo no tiene filas de precios.')
  }
  return { items, errors }
}

interface PriceChange {
  name: string
  model: string
  from: number | null
  to: number | null
}

export interface PriceListDiff {
  changed: Array<PriceChange>
  added: number
  removed: number
}

function itemKey(item: PriceListDraft): string {
  return [item.name, item.model, formatPricePer(item)].map((value) => fold(value.trim())).join('|')
}

/** What an upload would change: price changes by item, plus how many items come and go. */
export function comparePriceLists(
  current: ReadonlyArray<PriceListDraft>,
  next: ReadonlyArray<PriceListDraft>,
): PriceListDiff {
  const before = new Map(current.map((item) => [itemKey(item), item]))
  const changed: Array<PriceChange> = []
  let added = 0
  for (const item of next) {
    const key = itemKey(item)
    const previous = before.get(key)
    if (!previous) {
      added++
    } else if (previous.price !== item.price) {
      changed.push({ name: item.name, model: item.model, from: previous.price, to: item.price })
    }
    before.delete(key)
  }
  return { changed, added, removed: before.size }
}

export function shareMessage(url: string): string {
  return `Hola! Te paso la lista de precios actualizada de Sanyi Lights: ${url}`
}

export function priceListUrl(origin: string, token: string): string {
  return `${origin}/lista/${encodeURIComponent(token)}`
}

// Store ----------------------------------------------------------------------

export interface PriceListStore {
  /** The public read: null when the link is unknown or revoked. A valid read counts the visit and remembers the link. */
  loadByToken(token: string): Promise<PriceList | null>
  loadItems(): Promise<Array<PriceListItem>>
  loadSettings(): Promise<{ updated_on: string; sectors: Array<string> }>
  saveItem(item: PriceListItem): Promise<void>
  addItem(item: PriceListDraft & { sort: number }): Promise<void>
  deleteItem(id: number): Promise<void>
  replaceAll(
    items: Array<PriceListDraft>,
    updatedOn: string,
    sectors: Array<string>,
  ): Promise<number>
  /** Every link for admins; only their own for sellers (the Worker decides). */
  loadLinks(): Promise<Array<PriceListLink>>
  /** `days` null makes a link that never expires (admins only). */
  createLink(label: string, days: number | null): Promise<PriceListLink>
  setLinkRevoked(id: string, revoked: boolean): Promise<void>
  deleteLink(id: string): Promise<void>
  loadItemImages(): Promise<Array<string>>
}
