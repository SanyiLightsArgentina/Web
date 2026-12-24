/** A seller's panel account, as admins see it in Vendedores. */
export interface SellerAccount {
  id: string
  username: string
  created_at: string
  last_sign_in_at: string | null
  disabled: boolean
}

function text(raw: unknown, key: string): string | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const value: unknown = Object.getOwnPropertyDescriptor(raw, key)?.value
  return typeof value === 'string' ? value : null
}

export function parseSeller(raw: unknown): SellerAccount | null {
  const id = text(raw, 'id')
  const username = text(raw, 'username')
  const created = text(raw, 'created_at')
  if (!id || !username || !created || !raw || typeof raw !== 'object') {
    return null
  }
  const disabled: unknown = Object.getOwnPropertyDescriptor(raw, 'disabled')?.value
  return {
    id,
    username,
    created_at: created,
    last_sign_in_at: text(raw, 'last_sign_in_at'),
    disabled: disabled === true,
  }
}

export function parsePassword(raw: unknown): string {
  const password = text(raw, 'password')
  if (!password) {
    throw new Error('No se pudo completar la acción.')
  }
  return password
}
