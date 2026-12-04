import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useBackend } from '@/hooks/use-backend'
import { useToast } from '@/hooks/use-toast'
import { useTrack } from '@/hooks/use-track'
import {
  GENERAL_WHATSAPP_MESSAGE,
  modelWhatsAppMessage,
  modelsWhatsAppMessage,
  whatsappUrl,
} from '@/lib/contact'
import { queryKeys, SITE_SETTINGS_STALE_TIME_MS } from '@/lib/queries'

/**
 * Opens WhatsApp using the site's configured phone number, routed through
 * BackendProvider and QueryClientProvider instead of global singletons.
 */
export function useWhatsAppContact() {
  const { catalog } = useBackend()
  const queryClient = useQueryClient()
  const track = useTrack()
  const { toast } = useToast()

  const open = useCallback(
    async (message: string) => {
      track({ kind: 'whatsapp_click' })
      const popup = window.open('about:blank', '_blank')
      if (popup) {
        popup.opener = null
      }
      try {
        const { contact } = await queryClient.fetchQuery({
          queryKey: queryKeys.siteSettings,
          queryFn: () => catalog.loadSiteSettings(),
          staleTime: SITE_SETTINGS_STALE_TIME_MS,
        })
        const url = whatsappUrl(contact.phone, message)
        if (popup) {
          popup.location.href = url
        } else {
          window.location.assign(url)
        }
      } catch {
        popup?.close()
        toast({
          title: 'No se pudo cargar el contacto',
          description: 'Volvé a intentar.',
          variant: 'destructive',
        })
      }
    },
    [catalog, queryClient, toast, track],
  )

  return {
    openWhatsApp: useCallback(() => {
      void open(GENERAL_WHATSAPP_MESSAGE)
    }, [open]),
    openWhatsAppForModel: useCallback(
      (model: string) => {
        void open(modelWhatsAppMessage(model))
      },
      [open],
    ),
    openWhatsAppForModels: useCallback(
      (models: ReadonlyArray<string>) => {
        void open(modelsWhatsAppMessage(models))
      },
      [open],
    ),
  }
}
