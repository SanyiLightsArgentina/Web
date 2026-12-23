import { expect, it, vi } from 'bun:test'
import { createBackendFor, createSupabaseBackend } from './backend'
import { createMemoryTrackingSession } from './site-metrics'

it('credits subsequent Site metrics to the Price-list link a client opened in the same session', async () => {
  const calls: Array<[string, unknown]> = []
  const client: any = {
    rpc: async (name: string, args: unknown) => {
      calls.push([name, args])
      return name === 'get_price_list'
        ? { data: { updated_on: null, sectors: [], items: [] }, error: null }
        : { data: null, error: null }
    },
  }
  const session = createMemoryTrackingSession({ visitorId: 'visitor-1' })
  const backend = createSupabaseBackend(client, 'https://storage.test', session)

  await backend.priceList.loadByToken('tok')
  await backend.metrics.track({ kind: 'whatsapp_click' })

  expect(calls).toEqual([
    ['get_price_list', { p_token: 'tok', p_session: 'visitor-1' }],
    ['track_site_event', expect.objectContaining({ p_session: 'visitor-1', p_token: 'tok' })],
  ])
})

it('writes media to the Cloudflare origin when a media origin is configured (#102)', async () => {
  const seen: Array<{ url: string; init: RequestInit | undefined }> = []
  const impl = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(input), init })
      return new Response(null, { status: 201 })
    },
    { preconnect: (_url: string | URL) => {} },
  )
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(impl)
  try {
    const client: any = {
      auth: {
        getSession: async () => ({
          data: { session: { access_token: 'admin-token' } },
          error: null,
        }),
      },
    }
    const session = createMemoryTrackingSession({ visitorId: 'visitor-1' })
    const backend = createSupabaseBackend(
      client,
      'https://storage.test',
      session,
      'https://media.test',
    )
    const file = new File(['mp4'], 'clip.mp4', { type: 'video/mp4' })
    const url = await backend.media.start().upload(file, { kind: 'product-video', model: 'A' })
    expect(url).toMatch(
      /^https:\/\/media\.test\/media\/product-videos\/products\/A\/videos\/.+\.mp4$/,
    )
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(seen[0]?.url).toBe(url)
    expect(seen[0]?.init?.method).toBe('PUT')
    expect(new Headers(seen[0]?.init?.headers).get('Authorization')).toBe('Bearer admin-token')
  } finally {
    fetchSpy.mockRestore()
  }
})

it('refuses a Cloudflare build that does not know its Worker (#104)', () => {
  const VITE_PUBLIC_SUPABASE_URL = 'https://proj.supabase.co'
  expect(() => createBackendFor({ VITE_BACKEND: 'cloudflare', VITE_PUBLIC_SUPABASE_URL })).toThrow(
    'VITE_MEDIA_ORIGIN',
  )
})
