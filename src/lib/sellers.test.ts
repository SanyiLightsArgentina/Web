import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'bun:test'
import { PANEL_DOMAIN, PANEL_USERNAME, normalizePanelUsername } from './auth'
import { createSupabaseSellerAccounts, SELLER_USERNAME } from './sellers'

const seller = {
  id: 'u1',
  username: 'vendedor',
  created_at: '2026-01-01T00:00:00.000Z',
  last_sign_in_at: null,
  disabled: false,
}

function fixture(reply: () => { data: unknown; error: unknown }) {
  const invoke = vi.fn(async () => reply())
  const client: any = { functions: { invoke } }
  return { store: createSupabaseSellerAccounts(client), invoke }
}

function failing(error: unknown) {
  return fixture(() => ({ data: null, error }))
}

describe('Managing Seller accounts through the backend', () => {
  it('lists valid Seller accounts and ignores malformed entries', async () => {
    const ana = { ...seller, id: 'u2', username: 'ana', disabled: true }
    const { store, invoke } = fixture(() => ({
      data: [ana, seller, { id: 'broken' }, null, 'nope'],
      error: null,
    }))

    expect(await store.list()).toEqual([ana, seller])
    expect(invoke).toHaveBeenCalledWith('panel-users', { body: { action: 'list' } })
  })

  it('fails loudly if Seller creation returns an incomplete account or missing password', async () => {
    const noSeller = fixture(() => ({ data: { password: 's3cret' }, error: null }))
    await expect(noSeller.store.create('vendedor')).rejects.toThrow('No se pudo crear la cuenta.')

    const noPassword = fixture(() => ({ data: { seller }, error: null }))
    await expect(noPassword.store.create('vendedor')).rejects.toThrow(
      'No se pudo completar la acción.',
    )
  })

  it('surfaces the server error message when Seller management fails', async () => {
    const { store } = failing({
      context: { json: async () => ({ error: 'Ya existe una cuenta con ese usuario.' }) },
    })
    await expect(store.create('vendedor')).rejects.toThrow('Ya existe una cuenta con ese usuario.')
  })

  it('falls back to a clear action-specific error when the server error cannot be read', async () => {
    const unreadable = failing({
      context: {
        json: async () => {
          throw new Error('not json')
        },
      },
    })
    await expect(unreadable.store.resetPassword('ana')).rejects.toThrow(
      'No se pudo cambiar la contraseña.',
    )

    const noMessage = failing({ context: { json: async () => ({ error: 42 }) } })
    await expect(noMessage.store.setDisabled('ana', true)).rejects.toThrow(
      'No se pudo actualizar la cuenta.',
    )

    const notAResponse = failing({ message: 'network down' })
    await expect(notAResponse.store.list()).rejects.toThrow('No se pudieron cargar los vendedores.')
  })
})

// supabase/functions/panel-users and scripts/dev-mock/server.mjs repeat these rules on
// purpose (Deno and plain Node cannot import from src/lib). These checks fail when one
// side changes without the other.
const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')
const authSource = read('src/lib/auth.ts')
const edgeFunction = read('supabase/functions/panel-users/index.ts')
const devMock = read('scripts/dev-mock/server.mjs')

describe('Keeping Seller username and domain rules aligned across environments', () => {
  it('uses the same internal panel email domain across frontend, Edge Function, and local mock', () => {
    expect(authSource).toContain(`export const PANEL_DOMAIN = '${PANEL_DOMAIN}'`)
    expect(edgeFunction).toContain(`const DOMAIN = '${PANEL_DOMAIN}'`)
    expect(devMock).toContain(`@${PANEL_DOMAIN}`)
  })

  it('enforces the same Seller username format across frontend, Edge Function, and local mock', () => {
    expect(authSource).toContain(`export const PANEL_USERNAME = ${PANEL_USERNAME}`)
    expect(SELLER_USERNAME).toBe(PANEL_USERNAME)
    expect(edgeFunction).toContain(`const USERNAME = ${PANEL_USERNAME}`)
    expect(devMock).toContain(PANEL_USERNAME.toString())
  })

  it('normalizes Seller usernames before validation and enforces length and character limits', () => {
    expect(normalizePanelUsername('  Vendedor_1 ')).toBe('vendedor_1')
    expect(PANEL_USERNAME.test(normalizePanelUsername(' Vendedor_1 '))).toBe(true)
    expect(PANEL_USERNAME.test('a')).toBe(false)
    expect(PANEL_USERNAME.test('a'.repeat(40))).toBe(true)
    expect(PANEL_USERNAME.test('a'.repeat(41))).toBe(false)
    expect(PANEL_USERNAME.test('juan.perez')).toBe(false)
    expect(PANEL_USERNAME.test('Juan')).toBe(false)
  })
})
