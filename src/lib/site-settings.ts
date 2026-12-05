import { parseVideoSource } from './video-source'

export interface HeroSlide {
  type: 'image' | 'video'
  src: string
  title: string
  subtitle: string
  productRoute: string
  new: boolean
}
export interface SiteVideo {
  id: string
  title: string
  url: string
}
export interface ContactSettings {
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
/**
 * Limits every Site section save must respect. save_site_section
 * (supabase/migrations) enforces the same values server-side;
 * site-section-rules.test.ts fails when the two drift apart.
 */
export const SITE_SECTION_LIMITS = {
  maxClients: 100,
  maxCompanyLength: 160,
  maxSectionBytes: 262_144,
} as const

/** Category IDs are positive integers (serial keys). */
export const isCategoryId = (id: unknown): id is number =>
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

/** Normalize and validate edits, without applying read-time defaults to invalid drafts. */
export function prepareSiteSection(update: SiteSectionUpdate): SiteSectionUpdate {
  switch (update.key) {
    case 'hero':
      if (
        !update.value.length ||
        update.value.some(
          (s) => !s.title.trim() || !isWebUrl(s.src) || !/^\/[^/]/.test(s.productRoute),
        )
      ) {
        throw new Error(
          'Completá cada slide con título, URL de imagen o video y una ruta del sitio (por ejemplo /productos).',
        )
      }
      break
    case 'videos':
      if (
        !isWebUrl(update.value.channelUrl) ||
        update.value.items.some(
          (v) => !v.title.trim() || parseVideoSource(v.url).kind === 'unsupported',
        )
      ) {
        throw new Error(
          'Completá los títulos y usá enlaces de YouTube o URLs de archivos MP4/WebM para los videos.',
        )
      }
      break
    case 'contact':
      if (
        !/^\d{8,15}$/.test(update.value.phone) ||
        !update.value.phoneLabel.trim() ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(update.value.email) ||
        !isWebUrl(update.value.instagram) ||
        !isWebUrl(update.value.facebook)
      ) {
        throw new Error(
          'Revisá el WhatsApp (código de país y número, solo dígitos), el teléfono visible, el email y las redes sociales.',
        )
      }
      break
    case 'clients': {
      const value = update.value.map((c) => ({
        ...c,
        company: c.company.trim(),
        logo: c.logo.trim(),
        link: c.link.trim(),
      }))
      if (value.length > SITE_SECTION_LIMITS.maxClients) {
        throw new Error(`Podés cargar hasta ${SITE_SECTION_LIMITS.maxClients} empresas.`)
      }
      if (
        value.some(
          (c) =>
            !c.id ||
            !c.company ||
            c.company.length > SITE_SECTION_LIMITS.maxCompanyLength ||
            (c.logo && !isWebUrl(c.logo)) ||
            (c.link && !isWebUrl(c.link)),
        )
      ) {
        throw new Error(
          `Completá el nombre de cada empresa (hasta ${SITE_SECTION_LIMITS.maxCompanyLength} caracteres). Los logos y links deben ser URLs válidas (https://...).`,
        )
      }
      if (new Set(value.map((c) => c.id)).size !== value.length) {
        throw new Error('Hay empresas repetidas. Recargá la página y volvé a intentar.')
      }
      return { key: 'clients', value }
    }
    case 'category_order':
      if (!update.value.every(isCategoryId) || new Set(update.value).size !== update.value.length) {
        throw new Error('Revisá el orden de las categorías.')
      }
      break
    case 'clients_visible':
      if (typeof update.value !== 'boolean') {
        throw new Error('Elegí si la sección de clientes se muestra o no.')
      }
  }
  return update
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

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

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
