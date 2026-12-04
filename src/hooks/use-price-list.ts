import { useQuery } from '@tanstack/react-query'
import { useBackend } from '@/hooks/use-backend'
import { useAdminWrite } from '@/hooks/use-admin-write'
import { queryKeys } from '@/lib/query-keys'
import type { PriceListDraft, PriceListItem } from '@/lib/price-list'
import { visitorId } from '@/lib/site-metrics'

/** The client-facing read behind a private link. `data` is null for an unknown or revoked link. */
export function usePriceListByToken(token: string) {
  const store = useBackend().priceList
  return useQuery({
    queryKey: queryKeys.priceList(token),
    queryFn: () => store.loadByToken(token, visitorId() || null),
    staleTime: Infinity,
    retry: 1,
  })
}

/** Everything the admin Price list tab reads and writes. */
export function usePriceListAdmin() {
  const store = useBackend().priceList
  const { run, isSaving } = useAdminWrite()
  const items = useQuery({ queryKey: queryKeys.priceListItems, queryFn: () => store.loadItems() })
  const settings = useQuery({ queryKey: queryKeys.priceListSettings, queryFn: () => store.loadSettings() })
  const links = useQuery({ queryKey: queryKeys.priceListLinks, queryFn: () => store.loadLinks() })
  return {
    items, settings, links, isSaving,
    saveItem: (item: PriceListItem) => run('price-list', 'Equipo guardado', () => store.saveItem(item)),
    // New items sort last; the page groups by sector and family, so they still land in their family.
    addItem: (item: PriceListDraft) => run('price-list', 'Equipo agregado', () => store.addItem({ ...item, sort: 1_000_000 })),
    deleteItem: (id: number) => run('price-list', 'Equipo eliminado', () => store.deleteItem(id)),
    /** Publishes a new list, dated today. */
    replaceAll: (drafts: PriceListDraft[]) => {
      const sectors = [...new Set(drafts.map(item => item.sector))]
      const today = new Date().toLocaleDateString('en-CA')
      return run('price-list', 'Lista publicada', () => store.replaceAll(drafts, today, sectors))
    },
    createLink: (label: string) => run('price-link', 'Enlace creado', () => store.createLink(label)),
    setLinkRevoked: (id: string, revoked: boolean) =>
      run('price-link', revoked ? 'Enlace desactivado' : 'Enlace reactivado', () => store.setLinkRevoked(id, revoked)),
    deleteLink: (id: string) => run('price-link', 'Enlace borrado', () => store.deleteLink(id)),
    uploadImage: (file: File) => run('price-list', 'Foto subida', () => store.uploadImage(file)),
  }
}

export function useSiteMetrics(days: number) {
  const metrics = useBackend().metrics
  return useQuery({ queryKey: queryKeys.siteMetrics(days), queryFn: () => metrics.load(days), staleTime: 60_000 })
}
