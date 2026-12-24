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

/**
 * The one rule for admin and seller usernames; apps/api/src/auth.js repeats it.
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

/** Panel session authentication and observation, behind the Backend seam. */
export interface AdminAuthStore {
  authenticate(username: string, password: string): Promise<PanelUser>
  getSession(): Promise<PanelUser | null>
  signOut(): Promise<void>
  observe(onChange: (user: PanelUser | null) => void): () => void
}
