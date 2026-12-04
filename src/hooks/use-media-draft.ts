import { useEffect, useRef, useState } from 'react'
import type { MediaTarget } from '@/lib/media'
import { useBackend } from './use-backend'
import { useToast } from './use-toast'

/**
 * Staged uploads for one admin editor. It owns the media session lifetime: a
 * count of in-flight uploads, one publish at a time, upload failures as toasts,
 * and releasing whatever the editor never published when it closes.
 */
export function useMediaDraft() {
  const publication = useBackend().media
  const { toast } = useToast()
  const [session] = useState(() => publication.start())
  const [uploads, setUploads] = useState(0)
  const [isPublishing, setIsPublishing] = useState(false)
  const publishing = useRef(false)

  useEffect(
    () => () => {
      void session.discard()
    },
    [session],
  )

  const upload = async (
    file: File,
    target: MediaTarget,
    errorTitle = 'No se pudo subir el archivo',
  ): Promise<string | undefined> => {
    setUploads((count) => count + 1)
    try {
      return await session.upload(file, target)
    } catch (error) {
      toast({
        title: errorTitle,
        description: error instanceof Error ? error.message : 'Volvé a intentar.',
        variant: 'destructive',
      })
      return undefined
    } finally {
      setUploads((count) => count - 1)
    }
  }

  /** Runs `write` inside this editor's session; false when another publish is in flight or it failed. */
  const publish = async (
    previousUrls: ReadonlyArray<string>,
    write: () => Promise<ReadonlyArray<string>>,
  ): Promise<boolean> => {
    if (publishing.current) {
      return false
    }
    publishing.current = true
    setIsPublishing(true)
    try {
      await session.publish(previousUrls, write)
      return true
    } catch {
      // The admin write session reports the failure; the draft stays editable.
      return false
    } finally {
      publishing.current = false
      setIsPublishing(false)
    }
  }

  return { isUploading: uploads > 0, isPublishing, upload, publish }
}
