import { useQuery } from '@tanstack/react-query'
import { useBackend } from '@/hooks/use-backend'
import { parseSiteSettings } from '@sanyi/core/site-settings'
import type { SiteSectionUpdate } from '@sanyi/core/site-settings'
import { siteSettingsQueryOptions } from '@/lib/query-options'
import { useAdminWrite } from '@/hooks/use-admin-write'

// Shared fallback reference while site settings load so memoized selectors stay stable.
const FALLBACK_SITE_SETTINGS = parseSiteSettings(null)

export function useSiteSettings() {
  const backend = useBackend()
  const query = useQuery(siteSettingsQueryOptions(backend))
  return { ...query, settings: query.data ?? FALLBACK_SITE_SETTINGS }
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
