import { useQuery } from '@tanstack/react-query'
import { useBackend } from '@/hooks/use-backend'
import { parseSiteSettings } from '@/lib/site-settings'
import type { SiteSectionUpdate } from '@/lib/site-settings'
import { queryKeys, SITE_SETTINGS_STALE_TIME_MS } from '@/lib/queries'
import { useAdminWrite } from '@/hooks/use-admin-write'

export type { SiteSectionUpdate } from '@/lib/site-settings'

export function useSiteSettings() {
  const read = useBackend().catalog
  const query = useQuery({
    queryKey: queryKeys.siteSettings,
    queryFn: () => read.loadSiteSettings(),
    staleTime: SITE_SETTINGS_STALE_TIME_MS,
  })
  return { ...query, settings: query.data ?? parseSiteSettings(null) }
}

const successMessage = (update: SiteSectionUpdate) => {
  if (update.key === 'clients_visible') {
    return update.value ? 'Clientes visibles en el inicio' : 'Clientes ocultos en el inicio'
  }
  return update.key === 'clients' ? 'Clientes guardados' : 'Cambios guardados'
}

/** Site section saves share the admin session with catalog writes. */
export function useSaveSiteSection() {
  const { run, isSaving } = useAdminWrite()
  const { siteSections } = useBackend()
  return {
    mutateAsync: (update: SiteSectionUpdate) =>
      run(
        update.key === 'category_order' ? 'category-order' : 'site-section',
        successMessage(update),
        () => siteSections.save(update),
      ),
    isPending: isSaving,
  }
}
