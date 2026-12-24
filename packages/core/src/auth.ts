/** Admins run the whole panel; sellers only make and follow their own price-list links. */
export type PanelRole = 'admin' | 'seller'

export interface PanelUser {
  id: string
  username: string
  role: PanelRole
}

/** The one rule for admin and seller usernames. */
export const PANEL_USERNAME = /^[a-z0-9_-]{2,40}$/

/** Trims and lowercases what someone typed, before either validating or sending it. */
export function normalizePanelUsername(raw: string): string {
  return raw.trim().toLowerCase()
}

export const USERNAME_RULE_MESSAGE =
  'El usuario debe tener de 2 a 40 letras minúsculas, números, "-" o "_".'
