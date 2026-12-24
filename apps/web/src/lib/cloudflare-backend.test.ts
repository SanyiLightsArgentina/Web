import { describe, expect, it } from 'bun:test'
import { createCloudflareBackend } from './cloudflare-backend'
import { createMemoryTrackingSession } from './site-metrics'
import type { TrackingSession } from './site-metrics'

const ORIGIN = 'https://api.test'

interface Call {
  method: string
  path: string
  body: unknown
}

/** A browser whose Worker answers with `reply`; apps/api/src/backend.integration.mjs uses the real one. */
function browser(
  reply: (call: Call) => Response | Promise<Response>,
  session: TrackingSession = createMemoryTrackingSession({ visitorId: 'visitor-1' }),
) {
  const stored = new Map<string, string>()
  const calls: Array<Call> = []
  const backend = createCloudflareBackend(ORIGIN, {
    session,
    storage: {
      getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => void stored.set(key, value),
      removeItem: (key) => void stored.delete(key),
    },
    fetchImpl: async (url, init) => {
      const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
      const call = { method: init?.method ?? 'GET', path: url.slice(ORIGIN.length), body }
      calls.push(call)
      return reply(call)
    },
  })
  return { backend, calls, session }
}

const failing = (status: number, error = 'nope') =>
  browser(() => Response.json({ error }, { status }))
const offline = () =>
  browser(() => {
    throw new Error('offline')
  })

describe('Opening a Price list via a private link', () => {
  const list = { updated_on: '2026-12-01', sectors: ['Luces'], items: [] }

  it('counts the visit and credits later Site metrics to the link', async () => {
    const { backend, calls, session } = browser(() => Response.json(list))

    await expect(backend.priceList.loadByToken('tok')).resolves.toEqual(list)
    await backend.metrics.track({ kind: 'whatsapp_click' })

    expect(calls[0].path).toBe('/price-list/tok?session=visitor-1')
    expect(calls[1]).toMatchObject({
      path: '/tracking/events',
      body: { kind: 'whatsapp_click', session: 'visitor-1', token: 'tok' },
    })
    expect(session.rememberedPriceLink()).toBe('tok')
  })

  it('does not count or remember the link for automated browsers', async () => {
    const { backend, calls, session } = browser(
      () => Response.json(list),
      createMemoryTrackingSession({ visitorId: null }),
    )
    await backend.priceList.loadByToken('tok')
    expect(calls[0].path).toBe('/price-list/tok')
    expect(session.rememberedPriceLink()).toBeNull()
  })

  it('remembers nothing for an unknown link or a failed read', async () => {
    const unknown = failing(404)
    await expect(unknown.backend.priceList.loadByToken('nope')).resolves.toBeNull()
    expect(unknown.session.rememberedPriceLink()).toBeNull()

    const broken = failing(500)
    await expect(broken.backend.priceList.loadByToken('tok')).rejects.toThrow(
      'No se pudo cargar la lista de precios',
    )
    expect(broken.session.rememberedPriceLink()).toBeNull()
  })
})

describe('Creating a Price-list link', () => {
  it('trims the client label', async () => {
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
    const { backend, calls } = browser(() => Response.json(link))
    await expect(backend.priceList.createLink('  Cliente ', 7)).resolves.toEqual(link)
    expect(calls[0].body).toEqual({ label: 'Cliente', days: 7 })
  })

  it('explains the daily limit and hides other server errors', async () => {
    await expect(
      failing(429, 'Llegaste al límite de links por hoy.').backend.priceList.createLink('C', 7),
    ).rejects.toThrow('límite de links')
    await expect(failing(500).backend.priceList.createLink('C', 7)).rejects.toThrow(
      'No se pudo crear el enlace',
    )
  })
})

describe('Recording and loading Site metrics', () => {
  const vital = {
    metric: 'cls',
    value: 0.1,
    route: '/',
    release: 'dev',
    renderer: 'react-dom',
    attribution: '',
  } as const

  it('ignores automated browsers', async () => {
    const { backend, calls } = browser(
      () => new Response(null, { status: 204 }),
      createMemoryTrackingSession({ visitorId: null }),
    )
    await backend.metrics.track({ kind: 'whatsapp_click' })
    await backend.metrics.recordWebVital(vital)
    expect(calls).toEqual([])
  })

  it('normalizes searches and ignores single-character ones', async () => {
    const { backend, calls } = browser(() => new Response(null, { status: 204 }))
    await backend.metrics.track({ kind: 'search', query: '  Beam   380 ', results: 4 })
    await backend.metrics.track({ kind: 'search', query: 'b', results: 0 })
    expect(calls).toHaveLength(1)
    expect(calls[0].body).toMatchObject({ kind: 'search', query: 'beam 380', results: 4 })
  })

  it('never breaks a page when tracking fails', async () => {
    const { backend } = offline()
    await expect(backend.metrics.track({ kind: 'whatsapp_click' })).resolves.toBeUndefined()
    await expect(backend.metrics.recordWebVital(vital)).resolves.toBeUndefined()
  })

  it('reports failed and malformed reports', async () => {
    const malformed = browser(() => Response.json({ rows: 'nope' }))
    for (const { backend } of [failing(500), malformed]) {
      for (const load of [
        () => backend.metrics.load(7),
        () => backend.metrics.loadLinks(7),
        () => backend.metrics.loadWebVitals(7),
      ]) {
        await expect(load()).rejects.toThrow('No se pudieron cargar las métricas')
      }
    }
  })
})

describe('Managing Seller accounts', () => {
  it('shows the server explanation, or a clear message for the action', async () => {
    const taken = 'Ya existe una cuenta con ese usuario.'
    await expect(failing(409, taken).backend.sellers.create('vendedor')).rejects.toThrow(taken)
    await expect(failing(500).backend.sellers.resetPassword('ana')).rejects.toThrow(
      'No se pudo cambiar la contraseña.',
    )
    await expect(offline().backend.sellers.list()).rejects.toThrow(
      'No se pudieron cargar los vendedores.',
    )
  })

  it('fails loudly if a new account comes back without its password', async () => {
    const { backend } = browser(() =>
      Response.json({ seller: { id: 'u1', username: 'ana', created_at: '2026-01-01' } }),
    )
    await expect(backend.sellers.create('ana')).rejects.toThrow('No se pudo crear la cuenta.')
  })
})

const save = ({ backend }: ReturnType<typeof browser>) =>
  backend.siteSections.save({ key: 'clients_visible', value: true })

describe('Saving a Site section', () => {
  it('shows the rule the Worker says it breaks, and otherwise points at the session', async () => {
    await expect(save(failing(400, 'Revisá el orden.'))).rejects.toThrow('Revisá el orden.')
    await expect(save(failing(403, 'Admin session required'))).rejects.toThrow('Verificá tu sesión')
    await expect(save(offline())).rejects.toThrow('Verificá tu sesión')
  })
})

it('deletes no media when it cannot read everything that references it', async () => {
  const { backend, calls } = browser(({ method, path }) => {
    if (method !== 'GET') {
      return new Response(null, { status: 204 })
    }
    return path === '/catalog/site-settings'
      ? Response.json({ error: 'offline' }, { status: 500 })
      : Response.json([])
  })
  const retired = `${ORIGIN}/media/product-content/products/A/content/documents/x.pdf`
  await backend.media.remove([retired], async () => {}).catch(() => {})
  expect(calls.some(({ method }) => method === 'DELETE')).toBe(false)
})

it('rejects malformed usernames before contacting the Worker', async () => {
  const { backend, calls } = browser(() => new Response(null))
  await expect(backend.auth.authenticate('bad user!', 'pw')).rejects.toThrow(
    'Credenciales incorrectas',
  )
  expect(calls).toEqual([])
})
