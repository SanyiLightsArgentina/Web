import type { SupabaseClient, User } from '@supabase/supabase-js'

export interface AdminUser {
  id: string
  username: string
  role: 'admin'
}

/** The only place that decides whether a Supabase user is an admin. */
export function getAdminUser(user: Pick<User, 'id' | 'app_metadata'> | null): AdminUser | null {
  if (!user || user.app_metadata?.role !== 'admin') {
    return null
  }
  const rawUsername: unknown = user.app_metadata.username
  const username = typeof rawUsername === 'string' && rawUsername ? rawUsername : 'admin'
  return { id: user.id, username, role: 'admin' }
}

/** Admin session authentication and observation, behind the Backend seam. */
export interface AdminAuthStore {
  authenticate(username: string, password: string): Promise<AdminUser>
  getSession(): Promise<AdminUser | null>
  signOut(): Promise<void>
  observe(onChange: (user: AdminUser | null) => void): () => void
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
      const admin = getAdminUser(data.user)
      if (!admin) {
        await client.auth.signOut()
        throw new Error('Acceso denegado')
      }
      return admin
    },

    async getSession() {
      const { data } = await client.auth.getSession()
      return getAdminUser(data.session?.user ?? null)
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
        onChange(getAdminUser(session?.user ?? null))
      })
      return () => subscription.unsubscribe()
    },
  }
}
