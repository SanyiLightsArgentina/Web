import type { PanelUser } from '@sanyi/core/auth'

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

/** Panel session authentication and observation, behind the Backend seam. */
export interface AdminAuthStore {
  authenticate(username: string, password: string): Promise<PanelUser>
  getSession(): Promise<PanelUser | null>
  signOut(): Promise<void>
  observe(onChange: (user: PanelUser | null) => void): () => void
}
