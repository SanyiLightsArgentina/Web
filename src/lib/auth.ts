import type { SupabaseClient, User } from '@supabase/supabase-js'

/** Admins run the whole panel; sellers only make and follow their own price-list links. */
export type PanelRole = 'admin' | 'seller'

export interface PanelUser {
  id: string
  username: string
  role: PanelRole
}

/** The only place that decides whether a Supabase user may use the panel, and as what. */
export function getPanelUser(user: Pick<User, 'id' | 'app_metadata'> | null): PanelUser | null {
  const role: unknown = user?.app_metadata?.role
  if (!user || (role !== 'admin' && role !== 'seller')) {
    return null
  }
  const rawUsername: unknown = user.app_metadata.username
  const username = typeof rawUsername === 'string' && rawUsername ? rawUsername : role
  return { id: user.id, username, role }
}

/** Panel session authentication and observation, behind the Backend seam. */
export interface AdminAuthStore {
  authenticate(username: string, password: string): Promise<PanelUser>
  getSession(): Promise<PanelUser | null>
  signOut(): Promise<void>
  observe(onChange: (user: PanelUser | null) => void): () => void
}

export function createSupabaseAdminAuth(client: SupabaseClient): AdminAuthStore {
  return {
    async authenticate(username, password) {
      const normalized = username.trim().toLowerCase()
      if (!/^[a-z0-9_-]+$/.test(normalized)) {
        throw new Error('Credenciales incorrectas')
      }
      // Internal Auth identifier; the admin keeps using their username.
      const { data, error } = await client.auth.signInWithPassword({
        email: `${normalized}@panel.sanyilights.invalid`,
        password,
      })
      if (error) {
        throw new Error('Credenciales incorrectas')
      }
      const user = getPanelUser(data.user)
      if (!user) {
        await client.auth.signOut()
        throw new Error('Acceso denegado')
      }
      return user
    },

    async getSession() {
      const { data } = await client.auth.getSession()
      return getPanelUser(data.session?.user ?? null)
    },

    async signOut() {
      const { error } = await client.auth.signOut()
      if (error) {
        throw new Error('No se pudo cerrar la sesión')
      }
    },

    observe(onChange) {
      const {
        data: { subscription },
      } = client.auth.onAuthStateChange((_event, session) => {
        onChange(getPanelUser(session?.user ?? null))
      })
      return () => subscription.unsubscribe()
    },
  }
}
