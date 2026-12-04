import { useEffect, useState } from 'react'
import { useBackend } from '@/hooks/use-backend'
import type { AdminUser } from '@/lib/auth'

export type AdminSessionStatus = 'loading' | 'signed-out' | 'signed-in'

export interface AdminSession {
  status: AdminSessionStatus
  user: AdminUser | null
  isLoggingIn: boolean
  login: (username: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

/**
 * Owns session restore, the auth subscription, sign-in and sign-out. The
 * admin page only reads `status` and renders one of two screens.
 */
export function useAdminSession(): AdminSession {
  const auth = useBackend().auth
  const [status, setStatus] = useState<AdminSessionStatus>('loading')
  const [user, setUser] = useState<AdminUser | null>(null)
  const [isLoggingIn, setIsLoggingIn] = useState(false)

  useEffect(() => {
    let active = true
    auth
      .getSession()
      .then((admin) => {
        if (!active) {
          return
        }
        setUser(admin)
        setStatus(admin ? 'signed-in' : 'signed-out')
      })
      .catch(() => {
        if (active) {
          setStatus('signed-out')
        }
      })

    const unsubscribe = auth.observe((admin) => {
      setUser(admin)
      setStatus(admin ? 'signed-in' : 'signed-out')
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [auth])

  const login = async (username: string, password: string) => {
    setIsLoggingIn(true)
    try {
      const admin = await auth.authenticate(username, password)
      setUser(admin)
      setStatus('signed-in')
    } finally {
      setIsLoggingIn(false)
    }
  }

  const logout = async () => {
    await auth.signOut()
    setUser(null)
    setStatus('signed-out')
  }

  return { status, user, isLoggingIn, login, logout }
}
