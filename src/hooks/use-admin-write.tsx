import { createContext, useContext, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useToast } from '@/hooks/use-toast'
import { invalidateAfterWrite } from '@/lib/queries'
import type { WriteKind } from '@/lib/queries'

export type WriteResult<T> = { ok: true; value: T } | { ok: false }

/** `serialize` keeps the failure so the caller can add its own feedback. */
export type SerializedWrite<T> = { ok: true; value: T } | { ok: false; error: unknown }

export interface AdminWriteSession {
  isSaving: boolean
  lastSaved: Date | null
  /** Synchronous read of the session lock, for event handlers that guard on a pending write. */
  isLocked: () => boolean
  run: <T>(kind: WriteKind, success: string, action: () => Promise<T>) => Promise<T>
  /**
   * Serialized, non-throwing action for callers that own their feedback. Busy
   * covers the whole action, so uploads and their write count as one save.
   */
  serialize: <T>(action: () => Promise<T>) => Promise<SerializedWrite<T>>
  /** Serialized, non-throwing write for UI callers: ignores double-submits and reports failures via toast. */
  tryRun: <T>(kind: WriteKind, success: string, action: () => Promise<T>) => Promise<WriteResult<T>>
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Volvé a intentar.'
}

function useAdminWriteSession(): AdminWriteSession {
  const client = useQueryClient()
  const { toast } = useToast()
  // A counter, not a boolean: overlapping writes must not clear the flag early.
  const [pending, setPending] = useState(0)
  const [lastSaved, setLastSaved] = useState<Date | null>(null)
  const locked = useRef(false)

  const run = async <T,>(
    kind: WriteKind,
    success: string,
    action: () => Promise<T>,
  ): Promise<T> => {
    setPending((count) => count + 1)
    try {
      const result = await action()
      await invalidateAfterWrite(client, kind)
      setLastSaved(new Date())
      toast({ title: success })
      setPending((count) => count - 1)
      return result
    } catch (error) {
      setPending((count) => count - 1)
      toast({
        variant: 'destructive',
        title: 'No se pudo guardar',
        description: messageOf(error),
      })
      throw error
    }
  }

  const serialize = async <T,>(action: () => Promise<T>): Promise<SerializedWrite<T>> => {
    if (locked.current) {
      return { ok: false, error: undefined }
    }
    locked.current = true
    setPending((count) => count + 1)
    let result: SerializedWrite<T>
    try {
      result = { ok: true, value: await action() }
    } catch (error) {
      result = { ok: false, error }
    }
    setPending((count) => count - 1)
    locked.current = false
    return result
  }

  const tryRun = async <T,>(
    kind: WriteKind,
    success: string,
    action: () => Promise<T>,
  ): Promise<WriteResult<T>> => {
    const result = await serialize(() => run(kind, success, action))
    return result.ok ? result : { ok: false }
  }

  return {
    isSaving: pending > 0,
    lastSaved,
    isLocked: () => locked.current,
    run,
    serialize,
    tryRun,
  }
}

const AdminWriteContext = createContext<AdminWriteSession | null>(null)

/**
 * One save session for every admin write. It owns busy, the last successful
 * save, user feedback, and which reads a write makes stale.
 */
export function AdminWriteProvider({ children }: { children: ReactNode }) {
  const session = useAdminWriteSession()
  return <AdminWriteContext.Provider value={session}>{children}</AdminWriteContext.Provider>
}

export function useAdminWrite(): AdminWriteSession {
  const session = useContext(AdminWriteContext)
  if (!session) {
    throw new Error('AdminWriteProvider is required')
  }
  return session
}
