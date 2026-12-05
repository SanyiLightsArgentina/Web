import type { SupabaseClient, User } from '@supabase/supabase-js'

/** Admins run the whole panel; sellers only make and follow their own price-list links. */
export type PanelRole = 'admin' | 'seller'

/** Where each role signs in. Sellers have their own login, apart from the admin panel. */
export const ADMIN_PATH = '/admin'
export const SELLER_PATH = '/vendedores'

/** The public site this panel belongs to, for links sent to people outside the panel. */
export const SITE_ORIGIN = 'https://sanyilights.com.ar'

/** Panel pages: no site chrome and no site metrics. */
export function isPanelPath(pathname: string): boolean {
  return [ADMIN_PATH, SELLER_PATH].some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  )
}

/** Panel accounts sign in with `<username>@PANEL_DOMAIN`; Supabase Auth only needs a valid email. */
export const PANEL_DOMAIN = 'panel.sanyilights.invalid'

/**
 * The one rule for admin and seller usernames. supabase/functions/panel-users and
 * scripts/dev-mock/server.mjs mirror it; src/lib/sellers.test.ts fails when they drift.
 */
export const PANEL_USERNAME = /^[a-z0-9_-]{2,40}$/

/** Trims and lowercases what someone typed, before either validating or sending it. */
export function normalizePanelUsername(raw: string): string {
  return raw.trim().toLowerCase()
}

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
      const normalized = normalizePanelUsername(username)
      if (!PANEL_USERNAME.test(normalized)) {
        throw new Error('Credenciales incorrectas')
      }
      // Internal Auth identifier; the admin keeps using their username.
      const { data, error } = await client.auth.signInWithPassword({
        email: `${normalized}@${PANEL_DOMAIN}`,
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
