import type { ReactNode } from 'react'
import { BackendProvider } from '@/hooks/use-backend'
import type { Backend } from '@/lib/backend'

type TestBackendParts = { [K in keyof Backend]?: Partial<Backend[K]> }

function unprovided(name: string): () => never {
  return () => {
    throw new Error(`test Backend: ${name} was not provided`)
  }
}

/** A Backend whose unprovided parts fail loudly instead of reaching Supabase. */
export function testBackend(parts: TestBackendParts): Backend {
  return {
    auth: {
      authenticate: unprovided('auth.authenticate'),
      getSession: unprovided('auth.getSession'),
      signOut: unprovided('auth.signOut'),
      observe: unprovided('auth.observe'),
      ...parts.auth,
    },
    catalog: {
      loadProducts: unprovided('catalog.loadProducts'),
      loadCategories: unprovided('catalog.loadCategories'),
      loadSiteSettings: unprovided('catalog.loadSiteSettings'),
      ...parts.catalog,
    },
    writes: {
      insertProduct: unprovided('writes.insertProduct'),
      updateProduct: unprovided('writes.updateProduct'),
      deleteProduct: unprovided('writes.deleteProduct'),
      insertCategory: unprovided('writes.insertCategory'),
      updateCategory: unprovided('writes.updateCategory'),
      deleteCategory: unprovided('writes.deleteCategory'),
      ...parts.writes,
    },
    siteSections: {
      save: unprovided('siteSections.save'),
      ...parts.siteSections,
    },
    media: {
      start: unprovided('media.start'),
      remove: unprovided('media.remove'),
      ...parts.media,
    },
    priceList: {
      loadByToken: unprovided('priceList.loadByToken'),
      loadItems: unprovided('priceList.loadItems'),
      loadSettings: unprovided('priceList.loadSettings'),
      saveItem: unprovided('priceList.saveItem'),
      addItem: unprovided('priceList.addItem'),
      deleteItem: unprovided('priceList.deleteItem'),
      replaceAll: unprovided('priceList.replaceAll'),
      loadLinks: unprovided('priceList.loadLinks'),
      createLink: unprovided('priceList.createLink'),
      setLinkRevoked: unprovided('priceList.setLinkRevoked'),
      deleteLink: unprovided('priceList.deleteLink'),
      loadItemImages: unprovided('priceList.loadItemImages'),
      ...parts.priceList,
    },
    metrics: {
      track: async () => {},
      load: unprovided('metrics.load'),
      loadLinks: unprovided('metrics.loadLinks'),
      rememberPriceLink: () => {},
      startsVisit: () => false,
      recordWebVital: async () => {},
      loadWebVitals: unprovided('metrics.loadWebVitals'),
      ...parts.metrics,
    },
    sellers: {
      list: unprovided('sellers.list'),
      create: unprovided('sellers.create'),
      resetPassword: unprovided('sellers.resetPassword'),
      setDisabled: unprovided('sellers.setDisabled'),
      ...parts.sellers,
    },
  }
}

export function backendWrapper(
  parts: TestBackendParts,
  Inner?: (props: { children: ReactNode }) => ReactNode,
) {
  const backend = testBackend(parts)
  return ({ children }: { children: ReactNode }) => (
    <BackendProvider backend={backend}>
      {Inner ? <Inner>{children}</Inner> : children}
    </BackendProvider>
  )
}
