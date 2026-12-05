import { useMemo } from 'react'
import { useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { useBackend } from '@/hooks/use-backend'
import { useAdminWrite } from '@/hooks/use-admin-write'
import {
  priceListByTokenQueryOptions,
  priceListItemsQueryOptions,
  priceListLinksQueryOptions,
  priceListSettingsQueryOptions,
  productsQueryOptions,
} from '@/lib/query-options'
import type { PriceListDraft, PriceListItem } from '@/lib/price-list'
import { siteProductIndex } from '@/lib/price-list'

/** The client-facing read behind a private link. `data` is null for an unknown or revoked link. */
export function usePriceListByToken(token: string) {
  const backend = useBackend()
  const queryClient = useQueryClient()
  const options = priceListByTokenQueryOptions(backend, token)
  // Route loaders await this read before rendering. If the cache already has
  // the list, skipping the mount refetch keeps the link from loading (and
  // counting a view) twice; without cached data the mount fetch is unchanged.
  const alreadyLoaded = queryClient.getQueryData(options.queryKey) !== undefined
  return useSuspenseQuery({
    ...options,
    refetchOnMount: alreadyLoaded ? false : options.refetchOnMount,
  })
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

/** Everything the admin Price list tab reads and writes. */
export function usePriceListAdmin() {
  const backend = useBackend()
  const { priceList: store, media } = backend
  const { run, tryRun } = useAdminWrite()
  const items = useQuery(priceListItemsQueryOptions(backend))
  const settings = useQuery(priceListSettingsQueryOptions(backend))
  const links = usePriceListLinks()
  return {
    items,
    settings,
    links,
    saveItem: (item: PriceListItem) =>
      run('price-list', 'Equipo guardado', () => store.saveItem(item)),
    // New items sort last; the page groups by sector and family, so they still land in their family.
    addItem: (item: PriceListDraft) =>
      run('price-list', 'Equipo agregado', () => store.addItem({ ...item, sort: 1_000_000 })),
    deleteItem: (item: Pick<PriceListItem, 'id' | 'image'>) =>
      tryRun('price-list', 'Equipo eliminado', () =>
        media.remove(item.image ? [item.image] : [], () => store.deleteItem(item.id)),
      ),
    /** Publishes a new list, dated today, and retires any dropped managed photos. */
    replaceAll: (drafts: Array<PriceListDraft>) => {
      const sectors = [...new Set(drafts.map((item) => item.sector))]
      const today = new Date().toLocaleDateString('en-CA')
      return tryRun('price-list', 'Lista publicada', async () => {
        const session = media.start()
        const publish = async () => {
          const previousImages = await store.loadItemImages()
          let written = 0
          await session.publish(previousImages, async () => {
            written = await store.replaceAll(drafts, today, sectors)
            return drafts.flatMap((draft) => (draft.image ? [draft.image] : []))
          })
          return written
        }
        return discardAfter(publish(), () => session.discard())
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
