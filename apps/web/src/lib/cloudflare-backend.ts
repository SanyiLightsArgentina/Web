import type { Product, Category } from '@sanyi/core/catalog'
import { PANEL_USERNAME, normalizePanelUsername } from '@sanyi/core/auth'
import type { PanelUser } from '@sanyi/core/auth'
import {
  parsePriceListItem,
  parsePriceListLink,
  parsePriceListPayload,
  preparePriceListItem,
} from '@sanyi/core/price-list'
import { parsePassword, parseSeller } from '@sanyi/core/sellers'
import {
  isLinkMetricsList,
  isSiteMetrics,
  isWebVitalsReport,
  normalizeSearch,
} from '@sanyi/core/metrics'
import { parseSiteSettings, prepareSiteSection, siteMediaUrls } from '@sanyi/core/site-settings'
import type { AdminAuthStore } from './auth'
import type { Backend } from './backend'
import { CatalogWriteError, productWritePayload } from './catalog-writes'
import type { CatalogWriteStore } from './catalog-writes'
import { createR2MediaStore } from './media'
import type { MediaFetch } from './media'
import { createMediaPublication } from './media-publication'
import type { PriceListStore } from './price-list'
import { publishedProductMedia } from './product-media'
import type { SellerAccountsStore } from './sellers'
import { browserTrackingSession } from './site-metrics'
import type { SiteMetricsStore, TrackingSession } from './site-metrics'

const SESSION_KEY = 'sanyi_panel_session'

/** Where the panel's session token lives between page loads. */
export type TokenStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

interface ApiRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  /** Skip the browser cache, and refresh what it holds. */
  fresh?: boolean
}

type Parse<T> = (raw: unknown) => T

/** The fields this adapter reads from Worker JSON, unverified until a parser checks them. */
interface RawBody {
  id?: unknown
  username?: unknown
  role?: unknown
  user?: unknown
  token?: unknown
  error?: unknown
  key?: unknown
  value?: unknown
  name?: unknown
  model?: unknown
  description?: unknown
  technical_description?: unknown
  images?: unknown
  contents?: unknown
  videos?: unknown
  count?: unknown
  seller?: unknown
}

const isObject = (raw: unknown): raw is RawBody =>
  typeof raw === 'object' && raw !== null && !Array.isArray(raw)

function malformed(): never {
  throw new TypeError('Unexpected response from the Worker')
}

const ignore = () => undefined

/** Every row must parse: a partial list could make media in use look unreferenced. */
const listOf =
  <T>(parse: (raw: unknown) => T | null): Parse<Array<T>> =>
  (raw) =>
    Array.isArray(raw) ? raw.map((entry: unknown) => parse(entry) ?? malformed()) : malformed()

function parsePanelUser(raw: unknown): PanelUser | null {
  if (!isObject(raw)) {
    return null
  }
  const { id, username, role } = raw
  return typeof id === 'string' &&
    typeof username === 'string' &&
    (role === 'admin' || role === 'seller')
    ? { id, username, role }
    : null
}

const parseSession = (raw: unknown) => (isObject(raw) ? parsePanelUser(raw.user) : null)

function parseLogin(raw: unknown): { user: PanelUser; token: string } | null {
  const user = parseSession(raw)
  return user && isObject(raw) && typeof raw.token === 'string' ? { user, token: raw.token } : null
}

function parseSettingRow(raw: unknown): { key: string; value: unknown } | null {
  return isObject(raw) && typeof raw.key === 'string' ? { key: raw.key, value: raw.value } : null
}

const isUrlList = (raw: unknown) =>
  Array.isArray(raw) && raw.every((url: unknown) => typeof url === 'string')

const isProduct = (raw: unknown): raw is Product =>
  isObject(raw) &&
  typeof raw.id === 'number' &&
  typeof raw.model === 'string' &&
  typeof raw.description === 'string' &&
  isUrlList(raw.images) &&
  isUrlList(raw.contents) &&
  isUrlList(raw.videos)

const isCategory = (raw: unknown): raw is Category =>
  isObject(raw) && typeof raw.id === 'number' && typeof raw.name === 'string'

const parseProduct = (raw: unknown) => (isProduct(raw) ? raw : malformed())
const parseCategory = (raw: unknown) => (isCategory(raw) ? raw : malformed())

function parseErrorMessage(raw: unknown): string {
  return isObject(raw) && typeof raw.error === 'string' ? raw.error : 'el servidor no respondió'
}

/** Replaces any failure with what the person should read. */
async function orFail<T>(message: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    throw new Error(message, { cause: error })
  }
}

const sellerPath = (username: string, action: 'reset' | 'disable' | 'enable') =>
  `/sellers/${encodeURIComponent(normalizePanelUsername(username))}/${action}`

/**
 * Every Backend contract over the Cloudflare Worker (apps/api), which serves
 * the D1 API and R2 media from one origin.
 */
export function createCloudflareBackend(
  workerOrigin: string,
  {
    session = browserTrackingSession,
    storage = localStorage,
    fetchImpl = (input, init) => fetch(input, init),
  }: { session?: TrackingSession; storage?: TokenStorage; fetchImpl?: MediaFetch } = {},
): Backend {
  const origin = workerOrigin.replace(/\/+$/, '')
  const observers = new Set<(user: PanelUser | null) => void>()

  const readToken = (): string | null => {
    try {
      return storage.getItem(SESSION_KEY)
    } catch {
      return null
    }
  }
  const endSession = () => {
    storage.removeItem(SESSION_KEY)
    for (const notify of observers) {
      notify(null)
    }
  }

  /** The signed-in user the Worker recognizes. A token it rejects ends the session here too. */
  const readSession = async (): Promise<PanelUser | null> => {
    const token = readToken()
    if (!token) {
      return null
    }
    const response = await fetchImpl(`${origin}/auth/session`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!response.ok) {
      throw new ApiError(response.status, 'No se pudo verificar la sesión')
    }
    const user = parseSession(await response.json())
    if (!user && readToken() === token) {
      endSession()
    }
    return user
  }

  const call = async <T>(
    path: string,
    parse: Parse<T>,
    { method = 'GET', body, fresh = false }: ApiRequest = {},
  ): Promise<T> => {
    const token = readToken()
    const headers: Record<string, string> = {}
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
    }
    const response = await fetchImpl(`${origin}${path}`, {
      method,
      headers,
      // The Worker lets visitors reuse the catalog; the panel must see its own
      // edits, and media cleanup must see every reference.
      cache: method === 'GET' && (fresh || token) ? 'reload' : 'default',
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const data: unknown = response.status === 204 ? null : await response.json().catch(() => null)
    if (!response.ok) {
      if (token && (response.status === 401 || response.status === 403)) {
        // Expired or disabled since the page loaded: the panel returns to its login.
        await readSession().catch(() => null)
      }
      throw new ApiError(response.status, parseErrorMessage(data))
    }
    return parse(data)
  }

  const auth: AdminAuthStore = {
    async authenticate(username, password) {
      const normalized = normalizePanelUsername(username)
      if (!PANEL_USERNAME.test(normalized)) {
        throw new Error('Credenciales incorrectas')
      }
      const login = await call('/auth/login', parseLogin, {
        method: 'POST',
        body: { username: normalized, password },
      }).catch((error: unknown) => {
        const message =
          error instanceof ApiError && error.status === 401
            ? 'Credenciales incorrectas'
            : 'No se pudo iniciar sesión. Volvé a intentar.'
        throw new Error(message, { cause: error })
      })
      if (!login) {
        throw new Error('Acceso denegado')
      }
      storage.setItem(SESSION_KEY, login.token)
      return login.user
    },
    getSession: readSession,
    // Sessions are stateless: forgetting the token is the whole sign-out.
    async signOut() {
      endSession()
    },
    observe(onChange) {
      observers.add(onChange)
      return () => {
        observers.delete(onChange)
      }
    },
  }

  const catalog = {
    loadProducts: ({ fresh }: { fresh?: boolean } = {}) =>
      orFail('No se pudieron cargar los productos', () =>
        call('/catalog/products', listOf(parseProduct), { fresh }),
      ),
    async loadProductDetail(model: string) {
      try {
        return await call(`/catalog/products/${encodeURIComponent(model)}`, (raw) => ({
          technical_description:
            isObject(raw) && typeof raw.technical_description === 'string'
              ? raw.technical_description
              : undefined,
        }))
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          return null
        }
        throw new Error('No se pudo cargar el producto', { cause: error })
      }
    },
    loadCategories: () =>
      orFail('No se pudieron cargar las categorías', () =>
        call('/catalog/categories', listOf(parseCategory)),
      ),
    loadSiteSettings: () =>
      orFail('No se pudo cargar la configuración del sitio', async () =>
        parseSiteSettings(await call('/catalog/site-settings', listOf(parseSettingRow))),
      ),
  }

  const write = async <T>(
    message: string,
    path: string,
    parse: Parse<T>,
    request: ApiRequest,
  ): Promise<T> => {
    try {
      return await call(path, parse, request)
    } catch (error) {
      throw new CatalogWriteError(
        error instanceof ApiError ? `${message}: ${error.message}` : message,
      )
    }
  }
  const writes: CatalogWriteStore = {
    insertProduct: (input) =>
      write('No se pudo agregar el producto', '/catalog/products', parseProduct, {
        method: 'POST',
        body: productWritePayload(input),
      }),
    updateProduct(id, updates) {
      const { id: _id, created_at: _createdAt, updated_at: _updatedAt, ...body } = updates
      return write('No se pudo actualizar el producto', `/catalog/products/${id}`, parseProduct, {
        method: 'PATCH',
        body,
      })
    },
    deleteProduct: (id) =>
      write('No se pudo eliminar el producto', `/catalog/products/${id}`, ignore, {
        method: 'DELETE',
      }),
    insertCategory: (name) =>
      write('No se pudo agregar la categoría', '/catalog/categories', parseCategory, {
        method: 'POST',
        body: { name },
      }),
    updateCategory: (id, name) =>
      write('No se pudo actualizar la categoría', `/catalog/categories/${id}`, parseCategory, {
        method: 'PATCH',
        body: { name },
      }),
    deleteCategory: (id) =>
      write('No se pudo eliminar la categoría', `/catalog/categories/${id}`, ignore, {
        method: 'DELETE',
      }),
  }

  const loadItems = () =>
    orFail('No se pudo cargar la lista de precios', () =>
      call('/price-list/items', listOf(parsePriceListItem)),
    )

  const priceList: PriceListStore = {
    async loadByToken(token) {
      const visitor = session.countedVisitorId()
      const query = visitor === null ? '' : `?session=${encodeURIComponent(visitor)}`
      const found = await call(
        `/price-list/${encodeURIComponent(token)}${query}`,
        parsePriceListPayload,
      ).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) {
          return null
        }
        throw new Error('No se pudo cargar la lista de precios', { cause: error })
      })
      // Only a counted read of a real link is credited.
      if (found && visitor !== null) {
        session.rememberPriceLink(token)
      }
      return found
    },
    loadItems,
    loadSettings: () =>
      orFail('No se pudo cargar la lista de precios', async () => {
        const data = await call('/price-list/settings', parsePriceListPayload)
        return {
          updated_on: data?.updated_on ?? new Date().toISOString().slice(0, 10),
          sectors: data?.sectors ?? [],
        }
      }),
    async saveItem({ id, ...fields }) {
      const body = preparePriceListItem(fields)
      await orFail('No se pudo guardar el equipo', () =>
        call(`/price-list/items/${id}`, ignore, { method: 'PATCH', body }),
      )
    },
    async addItem({ sort, ...fields }) {
      const body = { ...preparePriceListItem(fields), sort }
      await orFail('No se pudo agregar el equipo', () =>
        call('/price-list/items', ignore, { method: 'POST', body }),
      )
    },
    async deleteItem(id) {
      await orFail('No se pudo eliminar el equipo', () =>
        call(`/price-list/items/${id}`, ignore, { method: 'DELETE' }),
      )
    },
    replaceAll: (items, updatedOn, sectors) =>
      orFail('No se pudo importar la lista. No se modificó nada.', () =>
        call(
          '/price-list',
          (raw) => (isObject(raw) && typeof raw.count === 'number' ? raw.count : malformed()),
          { method: 'PUT', body: { items, updated_on: updatedOn, sectors } },
        ),
      ),
    loadLinks: () =>
      orFail('No se pudieron cargar los enlaces', () =>
        call('/price-list/links', listOf(parsePriceListLink)),
      ),
    async createLink(label, days) {
      const link = await call('/price-list/links', parsePriceListLink, {
        method: 'POST',
        body: { label: label.trim(), days },
      }).catch((error: unknown) => {
        // 429 is the seller's daily limit, and its message says what to do.
        const message =
          error instanceof ApiError && error.status === 429
            ? error.message
            : 'No se pudo crear el enlace'
        throw new Error(message, { cause: error })
      })
      if (!link) {
        throw new Error('No se pudo crear el enlace')
      }
      return link
    },
    async setLinkRevoked(id, revoked) {
      await orFail('No se pudo actualizar el enlace', () =>
        call(`/price-list/links/${id}/revoked`, ignore, { method: 'PATCH', body: { revoked } }),
      )
    },
    async deleteLink(id) {
      await orFail('No se pudo borrar el enlace', () =>
        call(`/price-list/links/${id}`, ignore, { method: 'DELETE' }),
      )
    },
    async loadItemImages() {
      return (await loadItems()).flatMap(({ image }) => (image ? [image] : []))
    },
  }

  const report = <T>(path: string, matches: (raw: unknown) => raw is T): Promise<T> =>
    orFail('No se pudieron cargar las métricas', () =>
      call(path, (raw) => (matches(raw) ? raw : malformed())),
    )
  /** Tracking must never break a page: failures are dropped. */
  const record = async (path: string, body: unknown) => {
    await call(path, ignore, { method: 'POST', body }).catch(ignore)
  }
  const metrics: SiteMetricsStore = {
    async track(event) {
      const visitor = session.countedVisitorId()
      const query = event.kind === 'search' ? normalizeSearch(event.query) : null
      if (visitor === null || (event.kind === 'search' && !query)) {
        return
      }
      await record('/tracking/events', {
        ...(event.kind === 'search' ? { ...event, query } : event),
        session: visitor,
        token: session.rememberedPriceLink(),
      })
    },
    load: (days) => report(`/metrics/site?days=${days}`, isSiteMetrics),
    loadLinks: (days) => report(`/metrics/links?days=${days}`, isLinkMetricsList),
    rememberPriceLink: (token) => session.rememberPriceLink(token),
    startsVisit: () => session.startsVisit(),
    async recordWebVital(sample) {
      if (session.countedVisitorId() !== null) {
        await record('/tracking/web-vitals', sample)
      }
    },
    loadWebVitals: (days) => report(`/metrics/web-vitals?days=${days}`, isWebVitalsReport),
  }

  /** Seller routes explain these rejections in Spanish; anything else gets the fallback. */
  const sellerCall = async <T>(
    path: string,
    fallback: string,
    parse: Parse<T>,
    request?: ApiRequest,
  ): Promise<T> => {
    try {
      return await call(path, parse, request)
    } catch (error) {
      const explained = error instanceof ApiError && [400, 404, 409].includes(error.status)
      throw new Error(explained ? error.message : fallback, { cause: error })
    }
  }
  const sellers: SellerAccountsStore = {
    list: () =>
      sellerCall('/sellers', 'No se pudieron cargar los vendedores.', listOf(parseSeller)),
    create: (username) =>
      sellerCall(
        '/sellers',
        'No se pudo crear la cuenta.',
        (raw) => ({
          seller: parseSeller(isObject(raw) ? raw.seller : null) ?? malformed(),
          password: parsePassword(raw),
        }),
        { method: 'POST', body: { username: normalizePanelUsername(username) } },
      ),
    resetPassword: (username) =>
      sellerCall(
        sellerPath(username, 'reset'),
        'No se pudo cambiar la contraseña.',
        parsePassword,
        { method: 'POST' },
      ),
    setDisabled: (username, disabled) =>
      sellerCall(
        sellerPath(username, disabled ? 'disable' : 'enable'),
        'No se pudo actualizar la cuenta.',
        ignore,
        { method: 'POST' },
      ),
  }

  return {
    auth,
    catalog,
    writes,
    siteSections: {
      async save(update) {
        const prepared = prepareSiteSection(update)
        await call(`/site-sections/${prepared.key}`, ignore, {
          method: 'PUT',
          body: { value: prepared.value },
        }).catch((error: unknown) => {
          // A 400 says which rule the section breaks (siteSectionProblem in @sanyi/core).
          const message =
            error instanceof ApiError && error.status === 400
              ? error.message
              : 'No se pudo guardar. Verificá tu sesión y volvé a intentar.'
          throw new Error(message, { cause: error })
        })
        return prepared
      },
    },
    media: createMediaPublication(
      createR2MediaStore(origin, async () => readToken(), fetchImpl),
      origin,
      async () => {
        const [products, settings, images] = await Promise.all([
          catalog.loadProducts(),
          catalog.loadSiteSettings(),
          priceList.loadItemImages(),
        ])
        return [...products.flatMap(publishedProductMedia), ...siteMediaUrls(settings), ...images]
      },
    ),
    priceList,
    metrics,
    sellers,
  }
}
