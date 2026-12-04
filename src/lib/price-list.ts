import type { SupabaseClient } from '@supabase/supabase-js'
import { PRODUCT_IMAGE_BUCKET, resizeProductImage } from './product-images'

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
  sectors: string[]
  items: PriceListItem[]
}

/** A private link to the price list, one per client so each can be measured and revoked. */
export interface PriceListLink {
  id: string
  token: string
  label: string
  created_at: string
  revoked_at: string | null
}

export interface PriceListSector {
  name: string
  families: { name: string; items: PriceListItem[] }[]
  items: PriceListItem[]
}

/** Sectors with many families open on a family picker instead of one long page. */
export const FAMILY_PICKER_MIN = 5

export function fold(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

export function slug(text: string): string {
  return fold(text).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

const usd = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 })

export function formatPrice(price: number | null): string | null {
  return price == null ? null : `US$ ${usd.format(price)}`
}

export function formatUpdatedOn(date: string | null): string | null {
  const match = date?.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : null
}

/**
 * Groups items by sector, then family, keeping list order. Sectors follow the
 * saved order; any sector missing from it goes last, in order of appearance.
 */
export function groupPriceList(items: readonly PriceListItem[], sectorOrder: readonly string[] = []): PriceListSector[] {
  const sectors = new Map<string, PriceListSector>()
  for (const item of items) {
    let sector = sectors.get(item.sector)
    if (!sector) {
      sector = { name: item.sector, families: [], items: [] }
      sectors.set(item.sector, sector)
    }
    sector.items.push(item)
    let family = sector.families.find(entry => entry.name === item.family)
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
export function searchPriceList(items: readonly PriceListItem[], text: string): PriceListItem[] {
  const needle = fold(text.trim())
  if (!needle) return items.slice()
  return items.filter(item => fold(`${item.name} ${item.model} ${item.family}`).includes(needle))
}

function modelKey(model: string): string {
  return fold(model).replace(/[^a-z0-9]/g, '')
}

/** Site products by normalized model, so a price-list item can link to its page on the site. */
export function siteProductIndex(products: readonly { model: string }[]): Map<string, string> {
  const index = new Map<string, string>()
  for (const product of products) {
    const key = modelKey(product.model)
    if (key && !index.has(key)) index.set(key, product.model)
  }
  return index
}

export function siteModelFor(item: Pick<PriceListItem, 'model'>, index: ReadonlyMap<string, string>): string | undefined {
  const key = modelKey(item.model)
  return key ? index.get(key) : undefined
}

// CSV ------------------------------------------------------------------------
// Semicolon-separated so it opens in a Spanish-locale spreadsheet without a wizard.

export const CSV_COLUMNS = ['sector', 'familia', 'nombre', 'modelo', 'precio', 'unidad', 'embalaje', 'nuevo', 'imagen'] as const

function csvCell(value: string): string {
  return /[";\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

export function priceListToCsv(items: readonly PriceListDraft[]): string {
  const rows = items.map(item => [
    item.sector, item.family, item.name, item.model,
    item.price == null ? '' : String(item.price).replace('.', ','),
    item.unit, item.pack, item.is_new ? 'si' : '', item.image,
  ].map(csvCell).join(';'))
  return [CSV_COLUMNS.join(';'), ...rows].join('\r\n') + '\r\n'
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  // Pasted from Excel or Sheets: tabs. Spanish-locale CSV: semicolons. Otherwise commas.
  const firstLine = text.split(/\r?\n/, 1)[0]
  const delimiter = firstLine.includes('\t') ? '\t' : firstLine.includes(';') ? ';' : ','
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === delimiter) { row.push(cell); cell = '' }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += char
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter(cells => cells.some(value => value.trim()))
}

/** "5000", "5.000", "5.000,50", "US$ 1,250.5" → number; blank or "consultar" → null. */
export function parsePrice(raw: string): number | null | undefined {
  let text = raw.replace(/us\$|u\$s|usd|\$/gi, '').replace(/\s/g, '')
  if (!text || /^consultar$/i.test(text)) return null
  const comma = text.lastIndexOf(',')
  const dot = text.lastIndexOf('.')
  if (comma > dot) text = text.replace(/\./g, '').replace(',', '.')
  else if (dot > comma && comma >= 0) text = text.replace(/,/g, '')
  else if (dot >= 0 && /^\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, '')
  const value = Number(text)
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : undefined
}

export interface CsvImport {
  items: PriceListDraft[]
  errors: string[]
}

/** Reads the admin CSV. Every row is checked; any error blocks the import. */
export function parsePriceListCsv(text: string): CsvImport {
  const rows = parseCsvRows(text.replace(/^\uFEFF/, ''))
  const errors: string[] = []
  if (!rows.length) return { items: [], errors: ['El archivo está vacío.'] }
  const header = rows[0].map(cell => fold(cell.trim()))
  const column = Object.fromEntries(CSV_COLUMNS.map(name => [name, header.indexOf(name)])) as Record<typeof CSV_COLUMNS[number], number>
  const missing = (['sector', 'familia', 'nombre', 'precio'] as const).filter(name => column[name] < 0)
  if (missing.length) return { items: [], errors: [`Faltan columnas: ${missing.join(', ')}.`] }
  const items: PriceListDraft[] = []
  rows.slice(1).forEach((cells, index) => {
    const line = index + 2
    const get = (name: typeof CSV_COLUMNS[number]) => (column[name] >= 0 ? cells[column[name]] ?? '' : '').trim()
    const price = parsePrice(get('precio'))
    const image = get('imagen')
    const draft: PriceListDraft = {
      sector: get('sector'), family: get('familia'), name: get('nombre'), model: get('modelo'),
      price: price ?? null, unit: get('unidad'), pack: get('embalaje'),
      is_new: /^(si|sí|s|1|x|true|nuevo)$/i.test(get('nuevo')), image,
    }
    if (!draft.sector || !draft.family || !draft.name) errors.push(`Fila ${line}: sector, familia y nombre son obligatorios.`)
    if (price === undefined) errors.push(`Fila ${line}: el precio "${get('precio')}" no es un número.`)
    if (image && !/^(https:\/\/|\/)/.test(image)) errors.push(`Fila ${line}: la imagen debe ser una URL https o una ruta del sitio.`)
    items.push(draft)
  })
  if (!items.length) errors.push('El archivo no tiene filas de precios.')
  return { items, errors }
}

export interface PriceChange {
  name: string
  model: string
  from: number | null
  to: number | null
}

export interface PriceListDiff {
  changed: PriceChange[]
  added: number
  removed: number
}

function itemKey(item: Pick<PriceListDraft, 'name' | 'model' | 'unit'>): string {
  return [item.name, item.model, item.unit].map(value => fold(value.trim())).join('|')
}

/** What an upload would change: price changes by item, plus how many items come and go. */
export function comparePriceLists(current: readonly PriceListDraft[], next: readonly PriceListDraft[]): PriceListDiff {
  const before = new Map(current.map(item => [itemKey(item), item]))
  const changed: PriceChange[] = []
  let added = 0
  for (const item of next) {
    const key = itemKey(item)
    const previous = before.get(key)
    if (!previous) added++
    else if (previous.price !== item.price) changed.push({ name: item.name, model: item.model, from: previous.price, to: item.price })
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
  loadItems(): Promise<PriceListItem[]>
  loadSettings(): Promise<{ updated_on: string; sectors: string[] }>
  saveItem(item: PriceListItem): Promise<void>
  addItem(item: PriceListDraft & { sort: number }): Promise<void>
  deleteItem(id: number): Promise<void>
  replaceAll(items: PriceListDraft[], updatedOn: string, sectors: string[]): Promise<number>
  loadLinks(): Promise<PriceListLink[]>
  createLink(label: string): Promise<PriceListLink>
  setLinkRevoked(id: string, revoked: boolean): Promise<void>
  deleteLink(id: string): Promise<void>
  /** Stores an item photo in Supabase Storage and returns its public URL. */
  uploadImage(file: File): Promise<string>
}

function fail(message: string): never {
  throw new Error(message)
}

const ITEM_COLUMNS = 'id, sector, family, name, model, price, unit, pack, is_new, image'

export function createSupabasePriceListStore(client: SupabaseClient): PriceListStore {
  return {
    async loadByToken(token, session) {
      const { data, error } = await client.rpc('get_price_list', { p_token: token, p_session: session })
      if (error) fail('No se pudo cargar la lista de precios')
      if (!data) return null
      const list = data as PriceList
      return { updated_on: list.updated_on, sectors: list.sectors ?? [], items: (list.items ?? []).map(item => ({ ...item, price: item.price == null ? null : Number(item.price) })) }
    },

    async loadItems() {
      const { data, error } = await client.from('price_list_items').select(ITEM_COLUMNS).order('sort').order('id')
      if (error) fail('No se pudo cargar la lista de precios')
      return (data ?? []).map(item => ({ ...item, price: item.price == null ? null : Number(item.price) })) as PriceListItem[]
    },

    async loadSettings() {
      const { data, error } = await client.from('price_list_settings').select('updated_on, sectors').eq('id', 1).maybeSingle()
      if (error) fail('No se pudo cargar la lista de precios')
      return { updated_on: data?.updated_on ?? new Date().toISOString().slice(0, 10), sectors: data?.sectors ?? [] }
    },

    async saveItem({ id, ...fields }) {
      const { error } = await client.from('price_list_items').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id)
      if (error) fail('No se pudo guardar el equipo')
    },

    async addItem(item) {
      const { error } = await client.from('price_list_items').insert(item)
      if (error) fail('No se pudo agregar el equipo')
    },

    async deleteItem(id) {
      const { error } = await client.from('price_list_items').delete().eq('id', id)
      if (error) fail('No se pudo eliminar el equipo')
    },


    async replaceAll(items, updatedOn, sectors) {
      const { data, error } = await client.rpc('replace_price_list', { p_items: items, p_updated_on: updatedOn, p_sectors: sectors })
      if (error) fail('No se pudo importar la lista. No se modificó nada.')
      return Number(data)
    },

    async loadLinks() {
      const { data, error } = await client.from('price_list_links').select('id, token, label, created_at, revoked_at').order('created_at', { ascending: false })
      if (error) fail('No se pudieron cargar los enlaces')
      return data ?? []
    },

    async createLink(label) {
      const { data, error } = await client.from('price_list_links').insert({ label: label.trim() }).select('id, token, label, created_at, revoked_at').single()
      if (error || !data) fail('No se pudo crear el enlace')
      return data
    },

    async setLinkRevoked(id, revoked) {
      const { error } = await client.from('price_list_links').update({ revoked_at: revoked ? new Date().toISOString() : null }).eq('id', id)
      if (error) fail('No se pudo actualizar el enlace')
    },

    async deleteLink(id) {
      const { error } = await client.from('price_list_links').delete().eq('id', id)
      if (error) fail('No se pudo borrar el enlace')
    },

    async uploadImage(file) {
      // Price-list photos live outside the catalog's managed folders, so catalog cleanup never removes them.
      const image = await resizeProductImage(file, 'card')
      const path = `price-list/${crypto.randomUUID()}.webp`
      const { error } = await client.storage.from(PRODUCT_IMAGE_BUCKET).upload(path, image, { cacheControl: '31536000', contentType: 'image/webp', upsert: false })
      if (error) fail('No se pudo subir la foto')
      return client.storage.from(PRODUCT_IMAGE_BUCKET).getPublicUrl(path).data.publicUrl
    },
  }
}
