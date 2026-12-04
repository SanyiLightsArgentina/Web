import type { SupabaseClient } from '@supabase/supabase-js'

/** Limits mirrored by scripts/price-list-and-metrics.sql. */
export const PRICE_LIST_LIMITS = {
  maxItems: 2000,
  sector: 60,
  family: 60,
  name: 160,
  model: 80,
  unit: 60,
  pack: 80,
  linkLabel: 120,
} as const

/** One line of the price list. A null price is shown as "Consultar". */
export interface PriceListItem {
  id: number
  sector: string
  family: string
  name: string
  model: string
  price: number | null
  unit: string
  pack: string
  is_new: boolean
  image: string
}

export type PriceListDraft = Omit<PriceListItem, 'id'>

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
  link: Pick<PriceListLink, 'revoked_at' | 'expires_at'>,
  now: number = Date.now(),
): LinkStatus {
  if (link.revoked_at) {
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
  const sectors = new Map<string, PriceListSector>()
  for (const item of items) {
    let sector = sectors.get(item.sector)
    if (!sector) {
      sector = { name: item.sector, families: [], items: [] }
      sectors.set(item.sector, sector)
    }
    sector.items.push(item)
    let family = sector.families.find((entry) => entry.name === item.family)
    if (!family) {
      family = { name: item.family, items: [] }
      sector.families.push(family)
    }
    family.items.push(item)
  }
  const rank = (name: string) => {
    const index = sectorOrder.indexOf(name)
    return index < 0 ? sectorOrder.length : index
  }
  return [...sectors.values()].sort((a, b) => rank(a.name) - rank(b.name))
}

/** Items whose name, model or family contains the text, accent- and case-insensitive. */
export function searchPriceList(
  items: ReadonlyArray<PriceListItem>,
  text: string,
): Array<PriceListItem> {
  const needle = fold(text.trim())
  if (!needle) {
    return items.slice()
  }
  return items.filter((item) => fold(`${item.name} ${item.model} ${item.family}`).includes(needle))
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

export function siteModelFor(
  item: Pick<PriceListItem, 'model'>,
  index: ReadonlyMap<string, string>,
): string | undefined {
  const key = modelKey(item.model)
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
  'unidad',
  'embalaje',
  'nuevo',
  'imagen',
] as const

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
      item.price === null ? '' : String(item.price).replace('.', ','),
      item.unit,
      item.pack,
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
  let row: Array<string> = []
  let cell = ''
  let quoted = false
  // Pasted from Excel or Sheets: tabs. Spanish-locale CSV: semicolons. Otherwise commas.
  const firstLine = text.split(/\r?\n/, 1)[0]
  const delimiter = firstLine.includes('\t') ? '\t' : firstLine.includes(';') ? ';' : ','
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (char === '"') {
        quoted = false
      } else {
        cell += char
      }
    } else if (char === '"') {
      quoted = true
    } else if (char === delimiter) {
      row.push(cell)
      cell = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') {
        i++
      }
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else {
      cell += char
    }
  }
  if (cell || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter((cells) => cells.some((value) => value.trim()))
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
  const column = new Map(CSV_COLUMNS.map((name) => [name, header.indexOf(name)] as const))
  const missing = (['sector', 'familia', 'nombre', 'precio'] as const).filter(
    (name) => (column.get(name) ?? -1) < 0,
  )
  if (missing.length) {
    return { items: [], errors: [`Faltan columnas: ${missing.join(', ')}.`] }
  }
  const items: Array<PriceListDraft> = []
  const dataRows = rows.slice(1)
  if (dataRows.length > PRICE_LIST_LIMITS.maxItems) {
    errors.push(`La lista no puede tener más de ${PRICE_LIST_LIMITS.maxItems} equipos.`)
  }
  const lengthRules: ReadonlyArray<
    [
      keyof Pick<PriceListDraft, 'sector' | 'family' | 'name' | 'model' | 'unit' | 'pack'>,
      string,
      number,
    ]
  > = [
    ['sector', 'sector', PRICE_LIST_LIMITS.sector],
    ['family', 'familia', PRICE_LIST_LIMITS.family],
    ['name', 'nombre', PRICE_LIST_LIMITS.name],
    ['model', 'modelo', PRICE_LIST_LIMITS.model],
    ['unit', 'unidad', PRICE_LIST_LIMITS.unit],
    ['pack', 'embalaje', PRICE_LIST_LIMITS.pack],
  ]
  dataRows.forEach((cells, index) => {
    const line = index + 2
    const get = (name: (typeof CSV_COLUMNS)[number]) => {
      const col = column.get(name) ?? -1
      return (col >= 0 ? (cells[col] ?? '') : '').trim()
    }
    const price = parsePrice(get('precio'))
    const image = get('imagen')
    const draft: PriceListDraft = {
      sector: get('sector'),
      family: get('familia'),
      name: get('nombre'),
      model: get('modelo'),
      price: price ?? null,
      unit: get('unidad'),
      pack: get('embalaje'),
      is_new: /^(si|sí|s|1|x|true|nuevo)$/i.test(get('nuevo')),
      image,
    }
    if (!draft.sector || !draft.family || !draft.name) {
      errors.push(`Fila ${line}: sector, familia y nombre son obligatorios.`)
    }
    for (const [field, label, max] of lengthRules) {
      if (Array.from(draft[field]).length > max) {
        errors.push(`Fila ${line}: ${label} supera los ${max} caracteres.`)
      }
    }
    if (price === undefined) {
      errors.push(`Fila ${line}: el precio "${get('precio')}" no es un número.`)
    }
    if (image && !/^(https:\/\/|\/)/.test(image)) {
      errors.push(`Fila ${line}: la imagen debe ser una URL https o una ruta del sitio.`)
    }
    items.push(draft)
  })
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

function itemKey(item: Pick<PriceListDraft, 'name' | 'model' | 'unit'>): string {
  return [item.name, item.model, item.unit].map((value) => fold(value.trim())).join('|')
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
  /** The public read: null when the link is unknown or revoked. */
  loadByToken(token: string, session: string | null): Promise<PriceList | null>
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

const ITEM_COLUMNS = 'id, sector, family, name, model, price, unit, pack, is_new, image'
const LINK_COLUMNS = 'id, token, label, created_at, revoked_at, expires_at, seller'

function parsePriceListItem(raw: unknown): PriceListItem | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const id: unknown = Object.getOwnPropertyDescriptor(raw, 'id')?.value
  if (typeof id !== 'number') {
    return null
  }
  const str = (key: string): string => {
    const value: unknown = Object.getOwnPropertyDescriptor(raw, key)?.value
    return typeof value === 'string' ? value : ''
  }
  const rawPrice: unknown = Object.getOwnPropertyDescriptor(raw, 'price')?.value
  return {
    id,
    sector: str('sector'),
    family: str('family'),
    name: str('name'),
    model: str('model'),
    price: rawPrice === null || rawPrice === undefined ? null : Number(rawPrice),
    unit: str('unit'),
    pack: str('pack'),
    is_new: Boolean(Object.getOwnPropertyDescriptor(raw, 'is_new')?.value),
    image: str('image'),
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
  const items = Array.isArray(rawItems)
    ? rawItems.flatMap((entry) => {
        const parsed = parsePriceListItem(entry)
        return parsed ? [parsed] : []
      })
    : []
  return { updated_on, sectors, items }
}

export function createSupabasePriceListStore(client: SupabaseClient) {
  return {
    async loadByToken(token, session) {
      const response = await client.rpc('get_price_list', { p_token: token, p_session: session })
      if (response.error) {
        fail('No se pudo cargar la lista de precios')
      }
      const raw: unknown = response.data
      return parsePriceListPayload(raw)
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
        price: item.price === null || item.price === undefined ? null : Number(item.price),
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
      const { error } = await client
        .from('price_list_items')
        .update({ ...fields, updated_at: new Date().toISOString() })
        .eq('id', id)
      if (error) {
        fail('No se pudo guardar el equipo')
      }
    },

    async addItem(item) {
      const { error } = await client.from('price_list_items').insert(item)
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
