import { useMemo } from 'react'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { useBackend } from '@/hooks/use-backend'
import { useAdminWrite } from '@/hooks/use-admin-write'
import type { MediaPublication, MediaPublicationSession } from '@/lib/media-publication'
import {
  priceListByTokenQueryOptions,
  priceListItemsQueryOptions,
  priceListLinksQueryOptions,
  priceListSettingsQueryOptions,
  productsQueryOptions,
} from '@/lib/query-options'
import type { PriceListDraft, PriceListItem } from '@sanyi/core/price-list'
import { siteProductIndex } from '@/lib/price-list'

/** The client-facing read behind a private link. `data` is null for an unknown or revoked link. */
export function usePriceListByToken(token: string) {
  const backend = useBackend()
  return useSuspenseQuery(priceListByTokenQueryOptions(backend, token))
}

/** Site products matched by model, but only once the first view needs the link. */
export function usePriceListSiteIndex(enabled: boolean) {
  const backend = useBackend()
  const { data } = useQuery({ ...productsQueryOptions(backend), enabled })
  return useMemo(() => siteProductIndex(data ?? []), [data])
}

/** Admin price-list links, shared by the Price list and Metrics tabs. */
export function usePriceListLinks() {
  const backend = useBackend()
  return useQuery(priceListLinksQueryOptions(backend))
}

/** Releases a media session once the work settles. Kept outside hooks so React Compiler never sees a try/finally. */
async function discardAfter<T>(work: Promise<T>, discard: () => Promise<void>): Promise<T> {
  try {
    return await work
  } finally {
    await discard()
  }
}

/** One price-list write under a fresh media session: it retires dropped photos, then releases staged ones. */
async function publishWithMedia<T>(
  publication: MediaPublication,
  previousUrls: ReadonlyArray<string>,
  write: () => Promise<T>,
  publishedUrls: (result: T) => ReadonlyArray<string>,
): Promise<T> {
  const session = publication.start()
  let result!: T
  await discardAfter(
    session.publish(previousUrls, async () => {
      result = await write()
      return publishedUrls(result)
    }),
    () => session.discard(),
  )
  return result
}

const draftImages = (draft: PriceListDraft) => (draft.image ? [draft.image] : [])

/** Everything the admin Price list tab reads and writes. */
export function usePriceListAdmin() {
  const backend = useBackend()
  const { priceList: store, media } = backend
  const { tryRun } = useAdminWrite()
  const items = useQuery(priceListItemsQueryOptions(backend))
  const settings = useQuery(priceListSettingsQueryOptions(backend))
  const links = usePriceListLinks()
  return {
    items,
    settings,
    links,
    saveItem: (session: MediaPublicationSession, item: PriceListItem, previousImage?: string) =>
      tryRun('price-list', 'Equipo guardado', () =>
        session.publish(previousImage ? [previousImage] : [], async () => {
          await store.saveItem(item)
          return draftImages(item)
        }),
      ),
    // New items sort last; the page groups by sector and family, so they still land in their family.
    addItem: (session: MediaPublicationSession, item: PriceListDraft) =>
      tryRun('price-list', 'Equipo agregado', () =>
        session.publish([], async () => {
          await store.addItem({ ...item, sort: 1_000_000 })
          return draftImages(item)
        }),
      ),
    deleteItem: (item: Pick<PriceListItem, 'id' | 'image'>) =>
      tryRun('price-list', 'Equipo eliminado', () =>
        publishWithMedia(
          media,
          item.image ? [item.image] : [],
          () => store.deleteItem(item.id),
          () => [],
        ),
      ),
    /** Publishes a new list, dated today, and retires any dropped managed photos. */
    replaceAll: (drafts: Array<PriceListDraft>) => {
      const sectors = [...new Set(drafts.map((item) => item.sector))]
      const today = new Date().toLocaleDateString('en-CA')
      return tryRun('price-list', 'Lista publicada', async () => {
        const previousImages = await store.loadItemImages()
        return publishWithMedia(
          media,
          previousImages,
          () => store.replaceAll(drafts, today, sectors),
          () => drafts.flatMap(draftImages),
        )
      })
    },
    ...usePriceListLinkActions(),
  }
}

/** Link writes shared by the admin Price list tab and the seller page. */
export function usePriceListLinkActions() {
  const store = useBackend().priceList
  const { tryRun, isSaving } = useAdminWrite()
  return {
    isSaving,
    createLink: (label: string, days: number | null) =>
      tryRun('price-link', 'Enlace creado', () => store.createLink(label, days)),
    setLinkRevoked: (id: string, revoked: boolean) =>
      tryRun('price-link', revoked ? 'Enlace desactivado' : 'Enlace reactivado', () =>
        store.setLinkRevoked(id, revoked),
      ),
    deleteLink: (id: string) => tryRun('price-link', 'Enlace borrado', () => store.deleteLink(id)),
  }
}
