import type { SupabaseClient } from '@supabase/supabase-js'
import { browserTrackingSession } from './site-metrics'
import type { TrackingSession } from './site-metrics'

/** Limits mirrored by supabase/migrations (price_list_items and replace_price_list). */
export const PRICE_LIST_LIMITS = {
  maxItems: 2000,
  sector: 60,
  family: 60,
  name: 160,
  model: 80,
  packType: 40,
  packQty: 100_000,
  linkLabel: 120,
} as const

/**
 * What the price buys. '' leaves it unsaid (the client reads it as one unit);
 * 'pack' means the whole pack described by pack_type and pack_qty.
 */
export const PRICE_PER = ['', 'unit', 'pack', 'kit'] as const
export type PricePer = (typeof PRICE_PER)[number]

/** Pack types offered in the admin; any other short text is allowed. */
export const PACK_TYPES = ['Flight case', 'Caja'] as const

/** One line of the price list. A null price is shown as "Consultar". */
export interface PriceListItem {
  id: number
  sector: string
  family: string
  name: string
  model: string
  price: number | null
  price_per: PricePer
  /** "Flight case", "Caja", or '' when the item ships loose. */
  pack_type: string
  /** Units per pack. */
  pack_qty: number | null
  /** Floor area the pack covers, in m² (LED floors and screens). */
  pack_area: number | null
  is_new: boolean
  image: string
}

export type PriceListDraft = Omit<PriceListItem, 'id'>

const LENGTH_RULES: ReadonlyArray<
  readonly [
    keyof Pick<PriceListDraft, 'sector' | 'family' | 'name' | 'model' | 'pack_type'>,
    string,
    number,
  ]
> = [
  ['sector', 'sector', PRICE_LIST_LIMITS.sector],
  ['family', 'familia', PRICE_LIST_LIMITS.family],
  ['name', 'nombre', PRICE_LIST_LIMITS.name],
  ['model', 'modelo', PRICE_LIST_LIMITS.model],
  ['pack_type', 'embalaje', PRICE_LIST_LIMITS.packType],
]

function normalizePriceListDraft({
  sector,
  family,
  name,
  model,
  price,
  price_per,
  pack_type,
  pack_qty,
  pack_area,
  is_new,
  image,
}: PriceListDraft): PriceListDraft {
  return {
    sector: sector.trim(),
    family: family.trim(),
    name: name.trim(),
    model: model.trim(),
    price,
    price_per,
    pack_type: pack_type.trim(),
    pack_qty,
    pack_area,
    is_new,
    image: image.trim(),
  }
}

function priceListItemProblems(item: PriceListDraft): Array<string> {
  const errors: Array<string> = []
  if (!item.sector || !item.family || !item.name) {
    errors.push('sector, familia y nombre son obligatorios.')
  }
  for (const [field, label, max] of LENGTH_RULES) {
    const value = item[field]
    if (value.length > max && Array.from(value).length > max) {
      errors.push(`${label} supera los ${max} caracteres.`)
    }
  }
  if (
    item.pack_qty !== null &&
    (!Number.isInteger(item.pack_qty) ||
      item.pack_qty < 1 ||
      item.pack_qty > PRICE_LIST_LIMITS.packQty)
  ) {
    errors.push(`la cantidad debe ser un número entero entre 1 y ${PRICE_LIST_LIMITS.packQty}.`)
  }
  if (item.pack_area !== null && (!Number.isFinite(item.pack_area) || item.pack_area <= 0)) {
    errors.push('los m2 deben ser un número mayor a 0.')
  }
  if (item.price !== null && (!Number.isFinite(item.price) || item.price < 0)) {
    errors.push('el precio debe ser un número mayor o igual a 0.')
  }
  if (!PRICE_PER.includes(item.price_per)) {
    errors.push('precio_por debe ser unidad, embalaje, kit o vacío.')
  }
  if (item.price_per === 'pack' && !item.pack_qty) {
    errors.push('el precio es por embalaje pero falta la cantidad.')
  }
  if (item.image && !/^(https:\/\/|\/)/.test(item.image)) {
    errors.push('la imagen debe ser una URL https o una ruta del sitio.')
  }
  return errors
}

/** Every rule a single item must satisfy, checked on the trimmed values that get stored. */
export function validatePriceListDraft(draft: PriceListDraft): Array<string> {
  return priceListItemProblems(normalizePriceListDraft(draft))
}

/** Trimmed item for storage; throws the first rule it breaks. */
export function preparePriceListItem(draft: PriceListDraft): PriceListDraft {
  const item = normalizePriceListDraft(draft)
  const errors = priceListItemProblems(item)
  if (errors.length) {
    throw new Error(errors[0])
  }
  return item
}

export interface PriceList {
  updated_on: string | null
  sectors: Array<string>
  items: Array<PriceListItem>
}

/** A private link to the price list, one per client so each can be measured and revoked. */
export interface PriceListLink {
  id: string
  token: string
  label: string
  created_at: string
  revoked_at: string | null
  invalidated: boolean
  /** When the link stops working; null for links that never expire. */
  expires_at: string | null
  /** The seller who made it; null when an admin did. */
  seller: string | null
}

/** How long a new link lasts, in days. Only admins may also choose a link that never expires. */
export const LINK_DURATIONS = [7, 15, 30] as const
export const DEFAULT_LINK_DAYS = 7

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

export function fold(text: string): string {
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

const usd = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 })

export function formatPrice(price: number | null): string | null {
  return price === null ? null : `US$ ${usd.format(price)}`
}

const area = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 })

type Pack = Pick<PriceListItem, 'pack_type' | 'pack_qty' | 'pack_area'>

/** "Flight case · 8 u. · 2 m²", or '' when the item has no pack. */
export function formatPack(item: Pack): string {
  return [
    item.pack_type.trim(),
    item.pack_qty ? `${item.pack_qty} u.` : '',
    item.pack_area ? `${area.format(item.pack_area)} m²` : '',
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
export function parsePack(raw: string): Pack | undefined {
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
export function parsePricePer(raw: string): PricePer | undefined {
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

export const CSV_COLUMNS = [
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

export interface PriceChange {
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
  /** Every link for admins; only their own for sellers (row-level security decides). */
  loadLinks(): Promise<Array<PriceListLink>>
  /** `days` null makes a link that never expires (admins only). */
  createLink(label: string, days: number | null): Promise<PriceListLink>
  setLinkRevoked(id: string, revoked: boolean): Promise<void>
  deleteLink(id: string): Promise<void>
  loadItemImages(): Promise<Array<string>>
}

function fail(message: string): never {
  throw new Error(message)
}

const LINK_COLUMNS = 'id, token, label, created_at, revoked_at, expires_at, seller, invalidated'
const ITEM_COLUMNS =
  'id, sector, family, name, model, price, price_per, pack_type, pack_qty, pack_area, is_new, image'

const toNumber = (value: unknown): number | null =>
  value === null || value === undefined || value === '' ? null : Number(value)

const toPricePer = (value: unknown): PricePer => PRICE_PER.find((entry) => entry === value) ?? ''

interface RawPriceListItem {
  id?: unknown
  sector?: unknown
  family?: unknown
  name?: unknown
  model?: unknown
  price?: unknown
  price_per?: unknown
  pack_type?: unknown
  pack_qty?: unknown
  pack_area?: unknown
  is_new?: unknown
  image?: unknown
}

function isRawPriceListItem(raw: unknown): raw is RawPriceListItem {
  return raw !== null && typeof raw === 'object'
}

function toStringOrEmpty(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function parsePriceListItem(raw: unknown): PriceListItem | null {
  if (!isRawPriceListItem(raw)) {
    return null
  }
  // RPC rows are decoded JSON. Fixed property names let these reads specialize.
  const id = Object.hasOwn(raw, 'id') ? raw.id : undefined
  if (typeof id !== 'number') {
    return null
  }
  const pricePer = Object.hasOwn(raw, 'price_per') ? raw.price_per : undefined
  return {
    id,
    sector: toStringOrEmpty(Object.hasOwn(raw, 'sector') ? raw.sector : undefined),
    family: toStringOrEmpty(Object.hasOwn(raw, 'family') ? raw.family : undefined),
    name: toStringOrEmpty(Object.hasOwn(raw, 'name') ? raw.name : undefined),
    model: toStringOrEmpty(Object.hasOwn(raw, 'model') ? raw.model : undefined),
    price: toNumber(Object.hasOwn(raw, 'price') ? raw.price : undefined),
    price_per: pricePer === 'unit' || pricePer === 'pack' || pricePer === 'kit' ? pricePer : '',
    pack_type: toStringOrEmpty(Object.hasOwn(raw, 'pack_type') ? raw.pack_type : undefined),
    pack_qty: toNumber(Object.hasOwn(raw, 'pack_qty') ? raw.pack_qty : undefined),
    pack_area: toNumber(Object.hasOwn(raw, 'pack_area') ? raw.pack_area : undefined),
    is_new: Boolean(Object.hasOwn(raw, 'is_new') ? raw.is_new : undefined),
    image: toStringOrEmpty(Object.hasOwn(raw, 'image') ? raw.image : undefined),
  }
}

function parsePriceListLink(raw: unknown): PriceListLink | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const text = (key: string): string | null => {
    const value: unknown = Object.getOwnPropertyDescriptor(raw, key)?.value
    return typeof value === 'string' ? value : null
  }
  const id = text('id')
  const token = text('token')
  const label = text('label')
  const created_at = text('created_at')
  if (!id || !token || label === null || !created_at) {
    return null
  }
  return {
    id,
    token,
    label,
    created_at,
    revoked_at: text('revoked_at'),
    invalidated: Object.getOwnPropertyDescriptor(raw, 'invalidated')?.value === true,
    expires_at: text('expires_at'),
    seller: text('seller'),
  }
}

function parsePriceListPayload(raw: unknown): PriceList | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const rawUpdated: unknown = Object.getOwnPropertyDescriptor(raw, 'updated_on')?.value
  const rawSectors: unknown = Object.getOwnPropertyDescriptor(raw, 'sectors')?.value
  const rawItems: unknown = Object.getOwnPropertyDescriptor(raw, 'items')?.value
  const updated_on = typeof rawUpdated === 'string' ? rawUpdated : null
  const sectors = Array.isArray(rawSectors)
    ? rawSectors.filter((s): s is string => typeof s === 'string')
    : []
  const items: Array<PriceListItem> = []
  if (Array.isArray(rawItems)) {
    const length = rawItems.length
    for (let index = 0; index < length; index++) {
      if (!(index in rawItems)) {
        continue
      }
      const entry: unknown = rawItems[index]
      const parsed = parsePriceListItem(entry)
      if (parsed) {
        items.push(parsed)
      }
    }
  }
  return { updated_on, sectors, items }
}

export function createSupabasePriceListStore(
  client: SupabaseClient,
  session: TrackingSession = browserTrackingSession,
) {
  return {
    async loadByToken(token) {
      const visitor = session.countedVisitorId()
      const response = await client.rpc('get_price_list', { p_token: token, p_session: visitor })
      if (response.error) {
        fail('No se pudo cargar la lista de precios')
      }
      const raw: unknown = response.data
      const list = parsePriceListPayload(raw)
      // Only a counted read of a real link is attributed: a revoked link or an
      // automated browser must not credit later activity to this token.
      if (list && visitor !== null) {
        session.rememberPriceLink(token)
      }
      return list
    },

    async loadItems() {
      const { data, error } = await client
        .from('price_list_items')
        .select(ITEM_COLUMNS)
        .order('sort')
        .order('id')
        .returns<Array<PriceListItem>>()
      if (error) {
        fail('No se pudo cargar la lista de precios')
      }
      return (data ?? []).map((item) => ({
        ...item,
        price: toNumber(item.price),
        price_per: toPricePer(item.price_per),
        pack_qty: toNumber(item.pack_qty),
        pack_area: toNumber(item.pack_area),
      }))
    },

    async loadSettings() {
      const { data, error } = await client
        .from('price_list_settings')
        .select('updated_on, sectors')
        .eq('id', 1)
        .maybeSingle<{ updated_on: string; sectors: Array<string> }>()
      if (error) {
        fail('No se pudo cargar la lista de precios')
      }
      return {
        updated_on: data?.updated_on ?? new Date().toISOString().slice(0, 10),
        sectors: data?.sectors ?? [],
      }
    },

    async saveItem({ id, ...fields }) {
      const item = preparePriceListItem(fields)
      const { error } = await client
        .from('price_list_items')
        .update({ ...item, updated_at: new Date().toISOString() })
        .eq('id', id)
      if (error) {
        fail('No se pudo guardar el equipo')
      }
    },

    async addItem(item) {
      const { sort, ...fields } = item
      const { error } = await client
        .from('price_list_items')
        .insert({ ...preparePriceListItem(fields), sort })
      if (error) {
        fail('No se pudo agregar el equipo')
      }
    },

    async deleteItem(id) {
      const { error } = await client.from('price_list_items').delete().eq('id', id)
      if (error) {
        fail('No se pudo eliminar el equipo')
      }
    },

    async replaceAll(items, updatedOn, sectors) {
      const { data, error } = await client
        .rpc('replace_price_list', { p_items: items, p_updated_on: updatedOn, p_sectors: sectors })
        .returns<number>()
      if (error) {
        fail('No se pudo importar la lista. No se modificó nada.')
      }
      return Number(data)
    },

    async loadLinks() {
      const { data, error } = await client
        .from('price_list_links')
        .select(LINK_COLUMNS)
        .order('created_at', { ascending: false })
      if (error) {
        fail('No se pudieron cargar los enlaces')
      }
      return data ?? []
    },

    async createLink(label, days) {
      const response = await client.rpc('create_price_list_link', {
        p_label: label.trim(),
        p_days: days,
      })
      if (response.error?.code === '54000') {
        fail('Llegaste al límite de links por hoy. Probá mañana o pedíselo a un administrador.')
      }
      const raw: unknown = response.data
      const link = response.error ? null : parsePriceListLink(raw)
      return link ?? fail('No se pudo crear el enlace')
    },

    async setLinkRevoked(id, revoked) {
      const { error } = await client.rpc('set_price_list_link_revoked', {
        p_id: id,
        p_revoked: revoked,
      })
      if (error) {
        fail('No se pudo actualizar el enlace')
      }
    },

    async deleteLink(id) {
      const { error } = await client.from('price_list_links').delete().eq('id', id)
      if (error) {
        fail('No se pudo borrar el enlace')
      }
    },

    /** Every image URL referenced by price-list items, paged for safe media retirement. */
    async loadItemImages(): Promise<Array<string>> {
      const PAGE_SIZE = 1000
      const urls: Array<string> = []
      let total: number | null = null
      let loaded = 0
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, count, error } = await client
          .from('price_list_items')
          .select('image', { count: 'exact' })
          .order('id', { ascending: true })
          .range(from, from + PAGE_SIZE - 1)
          .returns<Array<{ image: string }>>()
        if (error || !data || count === null || count === undefined) {
          fail('No se pudieron verificar los archivos en uso')
        }
        total ??= count
        for (const row of data) {
          if (row.image) {
            urls.push(row.image)
          }
        }
        loaded += data.length
        if (loaded >= total || data.length === 0) {
          break
        }
      }
      if (loaded !== total) {
        fail('No se pudieron verificar los archivos en uso')
      }
      return urls
    },
  } satisfies PriceListStore & { loadItemImages(): Promise<Array<string>> }
}
