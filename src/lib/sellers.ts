import type { SupabaseClient } from '@supabase/supabase-js'
import { normalizePanelUsername } from './auth'

/** A seller's panel account, as admins see it in Vendedores. */
export interface SellerAccount {
  id: string
  username: string
  created_at: string
  last_sign_in_at: string | null
  disabled: boolean
}

/** Seller usernames use the same rule as admins' (supabase/functions/panel-users mirrors it). */
export { PANEL_USERNAME as SELLER_USERNAME } from './auth'

/**
 * Seller accounts, through the panel-users Edge Function: creating Auth users needs the
 * service-role key, which only that function holds. New and reset passwords are returned
 * once and never stored.
 */
export interface SellerAccountsStore {
  list(): Promise<Array<SellerAccount>>
  create(username: string): Promise<{ seller: SellerAccount; password: string }>
  resetPassword(username: string): Promise<string>
  setDisabled(username: string, disabled: boolean): Promise<void>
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

function isResponse(value: unknown): value is Response {
  return (
    typeof value === 'object' &&
    value !== null &&
    'json' in value &&
    typeof value.json === 'function'
  )
}

/** The function's own message ("Ya existe…") when it sent one, otherwise a generic one. */
async function errorMessage(error: unknown, fallback: string): Promise<string> {
  // supabase-js puts the function's HTTP response on FunctionsHttpError.context.
  const context: unknown =
    typeof error === 'object' && error !== null
      ? Object.getOwnPropertyDescriptor(error, 'context')?.value
      : null
  if (!isResponse(context)) {
    return fallback
  }
  const body: unknown = await context.json().catch(() => null)
  return text(body, 'error') || fallback
}

type SellerAction = 'list' | 'create' | 'reset' | 'disable' | 'enable'

export function createSupabaseSellerAccounts(client: SupabaseClient): SellerAccountsStore {
  const call = async <T>(
    body: { action: SellerAction; username?: string },
    fallback: string,
    parse: (raw: unknown) => T,
  ): Promise<T> => {
    const response = await client.functions.invoke<unknown>('panel-users', { body })
    const failure: unknown = response.error
    if (failure) {
      throw new Error(await errorMessage(failure, fallback))
    }
    return parse(response.data)
  }
  return {
    list: () =>
      call({ action: 'list' }, 'No se pudieron cargar los vendedores.', (raw) =>
        Array.isArray(raw)
          ? raw.flatMap((entry: unknown) => {
              const seller = parseSeller(entry)
              return seller ? [seller] : []
            })
          : [],
      ),
    create: (username) =>
      call(
        { action: 'create', username: normalizePanelUsername(username) },
        'No se pudo crear la cuenta.',
        (raw) => {
          const child: unknown =
            raw && typeof raw === 'object'
              ? Object.getOwnPropertyDescriptor(raw, 'seller')?.value
              : null
          const seller = parseSeller(child)
          if (!seller) {
            throw new Error('No se pudo crear la cuenta.')
          }
          return { seller, password: parsePassword(raw) }
        },
      ),
    resetPassword: (username) =>
      call(
        { action: 'reset', username: normalizePanelUsername(username) },
        'No se pudo cambiar la contraseña.',
        parsePassword,
      ),
    setDisabled: (username, disabled) =>
      call(
        { action: disabled ? 'disable' : 'enable', username: normalizePanelUsername(username) },
        'No se pudo actualizar la cuenta.',
        () => undefined,
      ),
  }
}
