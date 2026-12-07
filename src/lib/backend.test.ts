import { expect, it } from 'bun:test'
import { createSupabaseBackend } from './backend'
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
