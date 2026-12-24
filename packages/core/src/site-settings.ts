import { parseVideoSource } from './video-source.ts'

export interface HeroSlide {
  type: 'image' | 'video'
  src: string
  title: string
  subtitle: string
  productRoute: string
  new: boolean
}
interface SiteVideo {
  id: string
  title: string
  url: string
}
interface ContactSettings {
  phone: string
  phoneLabel: string
  email: string
  address: string
  city: string
  hours: string
  instagram: string
  facebook: string
}
export interface SiteClient {
  id: string
  company: string
  logo: string
  link: string
}
export interface SiteSettings {
  clients: Array<SiteClient>
  /** Whether the home page shows the clients section. Hidden until an admin turns it on. */
  clients_visible: boolean
  hero: Array<HeroSlide>
  videos: { items: Array<SiteVideo>; channelUrl: string }
  contact: ContactSettings
  category_order: Array<number>
}
/** Limits every Site section save must respect. */
export const SITE_SECTION_LIMITS = {
  maxClients: 100,
  maxCompanyLength: 160,
  maxSectionBytes: 262_144,
} as const

/** Category IDs are positive integers (serial keys). */
const isCategoryId = (id: unknown): id is number =>
  typeof id === 'number' && Number.isInteger(id) && id > 0

export type SiteSectionUpdate = {
  [K in keyof SiteSettings]: { key: K; value: SiteSettings[K] }
}[keyof SiteSettings]

/** Media URLs one Site section references; sections without media reference none. */
export function siteSectionMediaUrls(update: SiteSectionUpdate): Array<string> {
  switch (update.key) {
    case 'hero':
      return update.value.map((slide) => slide.src)
    case 'videos':
      return update.value.items.map((video) => video.url)
    case 'clients':
      return update.value.map((client) => client.logo)
    default:
      return []
  }
}

/** Media URLs every Site section references. */
export function siteMediaUrls(settings: SiteSettings): Array<string> {
  return [
    ...siteSectionMediaUrls({ key: 'hero', value: settings.hero }),
    ...siteSectionMediaUrls({ key: 'videos', value: settings.videos }),
    ...siteSectionMediaUrls({ key: 'clients', value: settings.clients }),
  ]
}

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isText = (value: unknown): value is string => typeof value === 'string'
const hasText = (value: unknown): value is string => isText(value) && value.trim() !== ''
const isLink = (value: unknown): value is string => isText(value) && isWebUrl(value)
const isOptionalLink = (value: unknown) => value === '' || isLink(value)

const hasRepeats = (values: ReadonlyArray<unknown>) => new Set(values).size !== values.length

function heroProblem(value: unknown): string | null {
  const valid =
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (slide: unknown) =>
        isRecord(slide) &&
        (slide.type === 'image' || slide.type === 'video') &&
        hasText(slide.title) &&
        isLink(slide.src) &&
        isText(slide.productRoute) &&
        /^\/[^/]/.test(slide.productRoute),
    )
  return valid
    ? null
    : 'Completá cada slide con título, URL de imagen o video y una ruta del sitio (por ejemplo /productos).'
}

function videosProblem(value: unknown): string | null {
  const valid =
    isRecord(value) &&
    isLink(value.channelUrl) &&
    Array.isArray(value.items) &&
    value.items.every(
      (video: unknown) =>
        isRecord(video) &&
        hasText(video.title) &&
        isText(video.url) &&
        parseVideoSource(video.url).kind !== 'unsupported',
    )
  return valid
    ? null
    : 'Completá los títulos y usá enlaces de YouTube o URLs de archivos MP4/WebM para los videos.'
}

function contactProblem(value: unknown): string | null {
  const valid =
    isRecord(value) &&
    isText(value.phone) &&
    /^\d{8,15}$/.test(value.phone) &&
    hasText(value.phoneLabel) &&
    isText(value.email) &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email) &&
    isLink(value.instagram) &&
    isLink(value.facebook)
  return valid
    ? null
    : 'Revisá el WhatsApp (código de país y número, solo dígitos), el teléfono visible, el email y las redes sociales.'
}

function clientsProblem(value: unknown): string | null {
  const { maxClients, maxCompanyLength } = SITE_SECTION_LIMITS
  if (Array.isArray(value) && value.length > maxClients) {
    return `Podés cargar hasta ${maxClients} empresas.`
  }
  const valid =
    Array.isArray(value) &&
    value.every(
      (client: unknown) =>
        isRecord(client) &&
        isText(client.id) &&
        client.id !== '' &&
        hasText(client.company) &&
        Array.from(client.company.trim()).length <= maxCompanyLength &&
        isOptionalLink(client.logo) &&
        isOptionalLink(client.link),
    )
  if (!valid) {
    return `Completá el nombre de cada empresa (hasta ${maxCompanyLength} caracteres). Los logos y links deben ser URLs válidas (https://...).`
  }
  return hasRepeats(value.map((client: SiteClient) => client.id))
    ? 'Hay empresas repetidas. Recargá la página y volvé a intentar.'
    : null
}

/** Why a Site section cannot be saved, for the person editing it; null when it can. */
export function siteSectionProblem(key: string, value: unknown): string | null {
  if (
    new TextEncoder().encode(JSON.stringify(value ?? null)).length >
    SITE_SECTION_LIMITS.maxSectionBytes
  ) {
    return 'La sección tiene demasiado contenido. Quitá elementos y volvé a intentar.'
  }
  switch (key) {
    case 'hero':
      return heroProblem(value)
    case 'videos':
      return videosProblem(value)
    case 'contact':
      return contactProblem(value)
    case 'clients':
      return clientsProblem(value)
    case 'category_order':
      return Array.isArray(value) && value.every(isCategoryId) && !hasRepeats(value)
        ? null
        : 'Revisá el orden de las categorías.'
    case 'clients_visible':
      return typeof value === 'boolean' ? null : 'Elegí si la sección de clientes se muestra o no.'
    default:
      return 'Esa sección no existe.'
  }
}

/** Normalize and validate edits, without applying read-time defaults to invalid drafts. */
export function prepareSiteSection(update: SiteSectionUpdate): SiteSectionUpdate {
  const prepared: SiteSectionUpdate =
    update.key === 'clients'
      ? {
          key: 'clients',
          value: update.value.map((client) => ({
            ...client,
            company: client.company.trim(),
            logo: client.logo.trim(),
            link: client.link.trim(),
          })),
        }
      : update
  const problem = siteSectionProblem(prepared.key, prepared.value)
  if (problem) {
    throw new Error(problem)
  }
  return prepared
}

export const defaultSettings: SiteSettings = {
  hero: [
    {
      type: 'video',
      src: 'https://youtu.be/V8Z_ymp_-kg',
      title: 'SPL-LED-1260S',
      subtitle: '12*60W LED MOVING BAR ZOOM',
      productRoute: '/producto/SPL-LED-1260S',
      new: false,
    },
    {
      type: 'video',
      src: 'https://www.youtube.com/watch?v=vYeNbPc0vc4&t=12s',
      title: 'SPL-LED-M1260YZ IP',
      subtitle: '12*60W LED moving bar zoom',
      productRoute: '/producto/SPL-LED-M1260YZ IP',
      new: true,
    },
    {
      type: 'video',
      src: 'https://youtu.be/bDumjs4uDW8',
      title: 'SPL-LED-M700W Profile IP',
      subtitle: 'LED Moving Head Lights',
      productRoute: '/producto/SPL-LED-M700W Profile IP',
      new: true,
    },
  ],
  videos: {
    items: [
      {
        id: 'j2QAAahiwI8',
        title: 'GUSTTAVO LIMA BUTECO GYN AFTERMOVIE1',
        url: 'https://www.youtube.com/watch?v=j2QAAahiwI8',
      },
      {
        id: 'uNGhhmi-BhA',
        title: 'Laser derby SPL-LED-020M-A3',
        url: 'https://www.youtube.com/watch?v=uNGhhmi-BhA&t=39s',
      },
      {
        id: 'PLLYJxoyyR8',
        title: '12*40W LED zoom moving bar',
        url: 'https://www.youtube.com/watch?v=PLLYJxoyyR8',
      },
      {
        id: 'Y7igAG0c3Jo',
        title: 'SPL-LED-1940 IP',
        url: 'https://www.youtube.com/watch?v=Y7igAG0c3Jo',
      },
      {
        id: 'oTRCoCKXDDU',
        title: 'Rubik Economic Rubik',
        url: 'https://www.youtube.com/watch?v=oTRCoCKXDDU',
      },
      {
        id: 'wB5X6ttS6e0',
        title: 'SPL-LED-740',
        url: 'https://www.youtube.com/watch?v=wB5X6ttS6e0',
      },
      {
        id: 'RTfdyBXasYg',
        title: '200W LED BSW moving head',
        url: 'https://www.youtube.com/watch?v=RTfdyBXasYg',
      },
      {
        id: '5j-uRe7y8wE',
        title: 'Lade Buteco2023',
        url: 'https://www.youtube.com/watch?v=5j-uRe7y8wE',
      },
      {
        id: 'MBfeXkHwYIg',
        title: 'SPL-RGB-623',
        url: 'https://www.youtube.com/watch?v=MBfeXkHwYIg&t=4s',
      },
    ],
    channelUrl: 'https://www.youtube.com/@yispark',
  },
  contact: {
    phone: '5491171388885',
    phoneLabel: '(+54 9) 11 7138-8885',
    email: 'ventas@sanyilights.com',
    address: 'Chile 1380, C.A.B.A',
    city: 'Ciudad Autónoma',
    hours: 'Lun-Vie 9:00-18:00',
    instagram: 'https://www.instagram.com/sanyilightsar/',
    facebook: 'https://www.facebook.com/sanyilightsusa',
  },
  category_order: [],
  clients: [],
  clients_visible: false,
}

export interface SiteSettingsRow {
  key: string
  value: unknown
}

type JsonValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | ReadonlyArray<JsonValue>
  | { readonly [key: string]: JsonValue }
type JsonRecord = { readonly [key: string]: JsonValue }

const asString = (value: unknown, fallback: string): string =>
  typeof value === 'string' ? value : fallback

const asBoolean = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback

const clone = <T>(value: T): T => structuredClone(value)

function parseHero(value: unknown): Array<HeroSlide> {
  if (!Array.isArray(value)) {
    return clone(defaultSettings.hero)
  }
  const slides = value.flatMap((item): Array<HeroSlide> => {
    if (!isRecord(item)) {
      return []
    }
    const type = item.type === 'image' || item.type === 'video' ? item.type : null
    if (
      !type ||
      typeof item.src !== 'string' ||
      typeof item.title !== 'string' ||
      typeof item.subtitle !== 'string' ||
      typeof item.productRoute !== 'string'
    ) {
      return []
    }
    return [
      {
        type,
        src: item.src,
        title: item.title,
        subtitle: item.subtitle,
        productRoute: item.productRoute,
        new: asBoolean(item.new, false),
      },
    ]
  })
  return slides.length > 0 ? slides : clone(defaultSettings.hero)
}

function parseVideos(value: unknown): SiteSettings['videos'] {
  if (!isRecord(value)) {
    return clone(defaultSettings.videos)
  }
  const storedItems = value.items
  const items = Array.isArray(storedItems)
    ? storedItems.flatMap((item): Array<SiteVideo> => {
        if (
          !isRecord(item) ||
          typeof item.id !== 'string' ||
          typeof item.title !== 'string' ||
          typeof item.url !== 'string'
        ) {
          return []
        }
        return [{ id: item.id, title: item.title, url: item.url }]
      })
    : []

  return {
    items:
      items.length > 0 || (Array.isArray(storedItems) && storedItems.length === 0)
        ? items
        : clone(defaultSettings.videos.items),
    channelUrl: asString(value.channelUrl, defaultSettings.videos.channelUrl),
  }
}

function parseContact(value: unknown): ContactSettings {
  if (!isRecord(value)) {
    return clone(defaultSettings.contact)
  }
  return {
    phone: asString(value.phone, defaultSettings.contact.phone),
    phoneLabel: asString(value.phoneLabel, defaultSettings.contact.phoneLabel),
    email: asString(value.email, defaultSettings.contact.email),
    address: asString(value.address, defaultSettings.contact.address),
    city: asString(value.city, defaultSettings.contact.city),
    hours: asString(value.hours, defaultSettings.contact.hours),
    instagram: asString(value.instagram, defaultSettings.contact.instagram),
    facebook: asString(value.facebook, defaultSettings.contact.facebook),
  }
}

function parseCategoryOrder(value: unknown): Array<number> {
  if (!Array.isArray(value)) {
    return clone(defaultSettings.category_order)
  }
  return value.filter(isCategoryId)
}

function parseClients(value: unknown): Array<SiteClient> {
  if (!Array.isArray(value)) {
    return clone(defaultSettings.clients)
  }
  return value.flatMap((item): Array<SiteClient> => {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.company !== 'string') {
      return []
    }
    return [
      {
        id: item.id,
        company: item.company,
        logo: asString(item.logo, ''),
        link: asString(item.link, ''),
      },
    ]
  })
}

/**
 * Turns the stored rows into a complete SiteSettings value. Every section is
 * parsed on its own, so a partial or invalid row falls back to that section's
 * defaults instead of replacing the whole object.
 */
export function parseSiteSettings(
  rows: ReadonlyArray<SiteSettingsRow> | null | undefined,
): SiteSettings {
  const settings = clone(defaultSettings)
  for (const row of rows ?? []) {
    if (!isRecord(row) || typeof row.key !== 'string') {
      continue
    }
    switch (row.key) {
      case 'hero':
        settings.hero = parseHero(row.value)
        break
      case 'videos':
        settings.videos = parseVideos(row.value)
        break
      case 'contact':
        settings.contact = parseContact(row.value)
        break
      case 'category_order':
        settings.category_order = parseCategoryOrder(row.value)
        break
      case 'clients':
        settings.clients = parseClients(row.value)
        break
      case 'clients_visible':
        settings.clients_visible = asBoolean(row.value, defaultSettings.clients_visible)
        break
      default:
        break
    }
  }
  return settings
}

export function isWebUrl(value: string): boolean {
  try {
    return ['https:', 'http:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}
