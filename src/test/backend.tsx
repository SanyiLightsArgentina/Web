import type { ReactNode } from 'react'
import { BackendProvider } from '@/hooks/use-backend'
import type { Backend } from '@/lib/backend'

/** A Backend whose unprovided parts fail loudly instead of reaching Supabase. */
export function testBackend(parts: Partial<Backend>): Backend {
  const missing = (name: string) => new Proxy({}, {
    get: (_, key) => () => { throw new Error(`test Backend: ${name}.${String(key)} was not provided`) },
  })
  return {
    auth: missing('auth'),
    catalog: missing('catalog'),
    writes: missing('writes'),
    siteSections: missing('siteSections'),
    media: missing('media'),
    priceList: missing('priceList'),
    metrics: { track: async () => {}, load: async () => { throw new Error('test Backend: metrics.load was not provided') } },
    ...parts,
  } as Backend
}

export function backendWrapper(parts: Partial<Backend>, Inner?: (props: { children: ReactNode }) => ReactNode) {
  const backend = testBackend(parts)
  return ({ children }: { children: ReactNode }) => (
    <BackendProvider backend={backend}>{Inner ? <Inner>{children}</Inner> : children}</BackendProvider>
  )
}
