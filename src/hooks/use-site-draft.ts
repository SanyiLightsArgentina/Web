import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { siteSectionMediaUrls } from '@sanyi/core/site-settings'
import type { SiteSectionUpdate, SiteSettings } from '@sanyi/core/site-settings'
import { useMediaDraft } from './use-media-draft'
import { useSaveSiteSection } from './use-site-settings'

function sectionUpdate(settings: SiteSettings, section: keyof SiteSettings): SiteSectionUpdate {
  switch (section) {
    case 'hero':
      return { key: 'hero', value: settings.hero }
    case 'videos':
      return { key: 'videos', value: settings.videos }
    case 'contact':
      return { key: 'contact', value: settings.contact }
    case 'clients':
      return { key: 'clients', value: settings.clients }
    case 'category_order':
      return { key: 'category_order', value: settings.category_order }
    case 'clients_visible':
      return { key: 'clients_visible', value: settings.clients_visible }
  }
}

function moved<T>(items: Array<T>, from: number, to: number): Array<T> {
  if (from < 0 || from >= items.length || to < 0 || to >= items.length) {
    return items
  }
  const result = [...items]
  result.splice(to, 0, result.splice(from, 1)[0])
  return result
}

/**
 * The editor owns draft lifetime; refetching never overwrites unsaved changes.
 * Files uploaded while editing are published with the section save; replaced
 * and abandoned uploads are retired once nothing references them.
 */
export function useSiteDraft(initial: SiteSettings, section: keyof SiteSettings) {
  const [draft, setDraft] = useState(() => structuredClone(initial))
  const published = useRef(siteSectionMediaUrls(sectionUpdate(initial, section)))
  const { isUploading, isPublishing, upload, publish } = useMediaDraft()
  const save = useSaveSiteSection()
  const busy = isUploading || isPublishing || save.isPending

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) {
      return
    }
    let saved: SiteSectionUpdate | undefined
    const ok = await publish(published.current, async () => {
      saved = await save.mutateAsync(sectionUpdate(draft, section))
      return siteSectionMediaUrls(saved)
    })
    if (!ok || !saved) {
      return
    }
    const savedSection = saved
    published.current = siteSectionMediaUrls(savedSection)
    setDraft((previous) => ({ ...previous, [savedSection.key]: savedSection.value }))
  }
  return { draft, setDraft, busy, isSaving: save.isPending, isUploading, upload, submit, moved }
}
