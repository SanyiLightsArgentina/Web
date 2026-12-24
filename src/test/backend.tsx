import type { ReactNode } from 'react'
import { BackendProvider } from '@/hooks/use-backend'
import type { Backend } from '@/lib/backend'
import type { MediaTarget } from '@/lib/media'
import type { MediaPublication } from '@/lib/media-publication'

type TestBackendParts = { [K in keyof Backend]?: Partial<Backend[K]> }

function unprovided(name: string): () => never {
  return () => {
    throw new Error(`test Backend: ${name} was not provided`)
  }
}

export type InMemoryMediaPublication = MediaPublication & {
  /** URLs a publish, remove or discard dropped because nothing references them. */
  removed: Array<string>
}

/**
 * A MediaPublication for tests: uploads get a predictable URL, published URLs
 * count as referenced, and every dropped URL lands in `removed`.
 */
export function inMemoryMediaPublication({
  upload = async (file: File) => `https://media.test/${file.name}`,
  referenced = [],
}: {
  upload?: (file: File, target: MediaTarget) => Promise<string>
  referenced?: ReadonlyArray<string>
} = {}): InMemoryMediaPublication {
  const removed: Array<string> = []
  const references = new Set(referenced)
  const retire = (urls: ReadonlyArray<string>, kept: ReadonlyArray<string> = []) => {
    const retained = new Set([...kept, ...references])
    for (const url of urls) {
      if (url && !retained.has(url) && !removed.includes(url)) {
        removed.push(url)
      }
    }
  }
  return {
    removed,
    start() {
      const staged: Array<string> = []
      return {
        async upload(file, target) {
          const url = await upload(file, target)
          staged.push(url)
          return url
        },
        async publish(previousUrls, write) {
          const after = await write()
          for (const url of after) {
            references.add(url)
          }
          retire([...previousUrls, ...staged], after)
          staged.length = 0
        },
        async discard() {
          retire(staged)
          staged.length = 0
        },
      }
    },
    async remove(previousUrls, write) {
      await write()
      retire(previousUrls)
    },
  }
}

/** A Backend whose unprovided parts fail loudly instead of reaching the Worker. */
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
