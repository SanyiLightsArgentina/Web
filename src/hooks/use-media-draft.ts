import { useEffect, useRef, useState } from 'react'
import type { MediaTarget } from '@/lib/media'
import { errorMessage } from '@/lib/utils'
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
    let url: string | undefined
    try {
      url = await session.upload(file, target)
    } catch (error) {
      toast({
        title: errorTitle,
        description: errorMessage(error),
        variant: 'destructive',
      })
    }
    setUploads((count) => count - 1)
    return url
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
    let published = false
    try {
      await session.publish(previousUrls, write)
      published = true
    } catch {
      // The admin write session reports the failure; the draft stays editable.
    }
    publishing.current = false
    setIsPublishing(false)
    return published
  }

  return { session, isUploading: uploads > 0, isPublishing, upload, publish }
}
