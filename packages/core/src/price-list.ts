export const PRICE_LIST_LIMITS = {
  maxItems: 2000,
  sector: 60,
  family: 60,
  name: 160,
  model: 80,
  packType: 40,
  packQty: 100_000,
  linkLabel: 120,
  /** Longest link a person may ask for, in days. */
  linkDays: 90,
  linksPerSellerPerDay: 30,
} as const

/**
 * What the price buys. '' leaves it unsaid (the client reads it as one unit);
 * 'pack' means the whole pack described by pack_type and pack_qty.
 */
export const PRICE_PER = ['', 'unit', 'pack', 'kit'] as const
export type PricePer = (typeof PRICE_PER)[number]
const isPricePer = (value: string): value is PricePer => PRICE_PER.some((known) => known === value)
const PRICE_PER_PROBLEM = 'precio_por debe ser unidad, embalaje, kit o vacío.'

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

/** Every rule an already trimmed item breaks. */
export function priceListItemProblems(item: PriceListDraft): Array<string> {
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
  if (!isPricePer(item.price_per)) {
    errors.push(PRICE_PER_PROBLEM)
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

/** One item as the panel sends it; reports the first rule it breaks. */
export function readPriceListDraft(raw: unknown): { draft: PriceListDraft } | { error: string } {
  if (!isRawPriceListItem(raw) || Array.isArray(raw)) {
    return { error: 'Falta el equipo.' }
  }
  const price_per = toStringOrEmpty(raw.price_per).trim()
  if (!isPricePer(price_per)) {
    return { error: PRICE_PER_PROBLEM }
  }
  const draft = normalizePriceListDraft({
    sector: toStringOrEmpty(raw.sector),
    family: toStringOrEmpty(raw.family),
    name: toStringOrEmpty(raw.name),
    model: toStringOrEmpty(raw.model),
    price: toNumber(raw.price),
    price_per,
    pack_type: toStringOrEmpty(raw.pack_type),
    pack_qty: toNumber(raw.pack_qty),
    pack_area: toNumber(raw.pack_area),
    is_new: raw.is_new === true,
    image: toStringOrEmpty(raw.image),
  })
  const [error] = priceListItemProblems(draft)
  return error ? { error } : { draft }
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

const toNumber = (value: unknown): number | null =>
  value === null || value === undefined || value === '' ? null : Number(value)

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

export function parsePriceListItem(raw: unknown): PriceListItem | null {
  if (!isRawPriceListItem(raw)) {
    return null
  }
  // Rows are decoded JSON. Fixed property names let these reads specialize.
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

export function parsePriceListLink(raw: unknown): PriceListLink | null {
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

export function parsePriceListPayload(raw: unknown): PriceList | null {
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
