import { useQuery } from '@tanstack/react-query'
import { useBackend } from '@/hooks/use-backend'
import { useAdminWrite } from '@/hooks/use-admin-write'
import { queryKeys } from '@/lib/queries'
import type { PriceListDraft, PriceListItem } from '@/lib/price-list'
import { countedVisitorId } from '@/lib/site-metrics'

/** The client-facing read behind a private link. `data` is null for an unknown or revoked link. */
export function usePriceListByToken(token: string) {
  const store = useBackend().priceList
  return useQuery({
    queryKey: queryKeys.priceList(token),
    queryFn: () => store.loadByToken(token, countedVisitorId()),
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    retry: 1,
  })
}

/** Admin price-list links, shared by the Price list and Metrics tabs. */
export function usePriceListLinks() {
  const store = useBackend().priceList
  return useQuery({ queryKey: queryKeys.priceListLinks, queryFn: () => store.loadLinks() })
}

/** Everything the admin Price list tab reads and writes. */
export function usePriceListAdmin() {
  const { priceList: store, media } = useBackend()
  const { run, isSaving } = useAdminWrite()
  const items = useQuery({ queryKey: queryKeys.priceListItems, queryFn: () => store.loadItems() })
  const settings = useQuery({
    queryKey: queryKeys.priceListSettings,
    queryFn: () => store.loadSettings(),
  })
  const links = usePriceListLinks()
  return {
    items,
    settings,
    links,
    isSaving,
    saveItem: (item: PriceListItem) =>
      run('price-list', 'Equipo guardado', () => store.saveItem(item)),
    // New items sort last; the page groups by sector and family, so they still land in their family.
    addItem: (item: PriceListDraft) =>
      run('price-list', 'Equipo agregado', () => store.addItem({ ...item, sort: 1_000_000 })),
    deleteItem: (item: Pick<PriceListItem, 'id' | 'image'>) =>
      media.remove(item.image ? [item.image] : [], () =>
        run('price-list', 'Equipo eliminado', () => store.deleteItem(item.id)),
      ),
    /** Publishes a new list, dated today, and retires any dropped managed photos. */
    replaceAll: async (drafts: Array<PriceListDraft>) => {
      const sectors = [...new Set(drafts.map((item) => item.sector))]
      const today = new Date().toLocaleDateString('en-CA')
      let previousImages: Array<string> = []
      await run('price-list', 'Lista publicada', async () => {
        previousImages = await store.loadItemImages()
        return store.replaceAll(drafts, today, sectors)
      })
      await media
        .start()
        .publish(previousImages, async () =>
          drafts.flatMap((draft) => (draft.image ? [draft.image] : [])),
        )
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
