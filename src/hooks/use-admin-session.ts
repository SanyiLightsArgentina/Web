import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useBackend } from '@/hooks/use-backend'
import { toast } from '@/hooks/use-toast'
import type { PanelUser } from '@/lib/auth'
import { clearPanelQueries } from '@/lib/queries'
import { setTrackingOptOut } from '@/lib/site-metrics'

export type AdminSessionStatus = 'loading' | 'signed-out' | 'signed-in'

export interface AdminSession {
  status: AdminSessionStatus
  user: PanelUser | null
  isLoggingIn: boolean
  login: (username: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

/**
 * Owns session restore, the auth subscription, sign-in and sign-out, including
 * what each identity change means for the panel's cached reads.
 */
export function useAdminSession(): AdminSession {
  const auth = useBackend().auth
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<AdminSessionStatus>('loading')
  const [user, setUser] = useState<PanelUser | null>(null)
  const [isLoggingIn, setIsLoggingIn] = useState(false)
  const signedInUserId = useRef<string | null>(null)

  const applyUser = useCallback(
    (admin: PanelUser | null) => {
      const previousId = signedInUserId.current
      signedInUserId.current = admin?.id ?? null
      // A direct account switch never renders signed-out: evict on id change too.
      if (previousId !== null && previousId !== admin?.id) {
        clearPanelQueries(queryClient)
      }
      if (admin) {
        // Visits from an admin's or seller's browser are not customer traffic.
        setTrackingOptOut(true)
      }
      setUser(admin)
      setStatus(admin ? 'signed-in' : 'signed-out')
    },
    [queryClient],
  )

  useEffect(() => {
    let active = true
    auth
      .getSession()
      .then((admin) => {
        if (active) {
          applyUser(admin)
        }
      })
      .catch(() => {
        if (active) {
          setStatus('signed-out')
        }
      })

    const unsubscribe = auth.observe(applyUser)

    return () => {
      active = false
      unsubscribe()
    }
  }, [auth, applyUser])

  const login = async (username: string, password: string) => {
    setIsLoggingIn(true)
    try {
      applyUser(await auth.authenticate(username, password))
    } finally {
      setIsLoggingIn(false)
    }
  }

  const logout = async () => {
    try {
      await auth.signOut()
      applyUser(null)
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'No se pudo cerrar la sesión',
        description: error instanceof Error ? error.message : 'Volvé a intentar.',
      })
    }
  }

  return { status, user, isLoggingIn, login, logout }
}
