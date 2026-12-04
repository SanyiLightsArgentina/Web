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

describe('createSupabaseSellerAccounts', () => {
  it('lists the well-formed sellers the function returned', async () => {
    const ana = { ...seller, id: 'u2', username: 'ana', disabled: true }
    const { store, invoke } = fixture(() => ({
      data: [ana, seller, { id: 'broken' }, null, 'nope'],
      error: null,
    }))

    expect(await store.list()).toEqual([ana, seller])
    expect(invoke).toHaveBeenCalledWith('panel-users', { body: { action: 'list' } })
  })

  it('shows an empty list when the response is not an array', async () => {
    const { store } = fixture(() => ({ data: { sellers: [] }, error: null }))
    expect(await store.list()).toEqual([])
  })

  it('creates a seller with the normalized username and returns the password once', async () => {
    const { store, invoke } = fixture(() => ({
      data: { seller, password: 's3cret' },
      error: null,
    }))

    expect(await store.create('  Vendedor ')).toEqual({ seller, password: 's3cret' })
    expect(invoke).toHaveBeenCalledWith('panel-users', {
      body: { action: 'create', username: 'vendedor' },
    })
  })

  it('rejects a create response without a seller or a password', async () => {
    const noSeller = fixture(() => ({ data: { password: 's3cret' }, error: null }))
    await expect(noSeller.store.create('vendedor')).rejects.toThrow('No se pudo crear la cuenta.')

    const noPassword = fixture(() => ({ data: { seller }, error: null }))
    await expect(noPassword.store.create('vendedor')).rejects.toThrow(
      'No se pudo completar la acción.',
    )
  })

  it('resets a password, normalizing the username', async () => {
    const { store, invoke } = fixture(() => ({ data: { password: 'n3w' }, error: null }))

    expect(await store.resetPassword(' Ana ')).toBe('n3w')
    expect(invoke).toHaveBeenCalledWith('panel-users', {
      body: { action: 'reset', username: 'ana' },
    })
  })

  it('rejects a reset response without a password', async () => {
    const { store } = fixture(() => ({ data: {}, error: null }))
    await expect(store.resetPassword('ana')).rejects.toThrow('No se pudo completar la acción.')
  })

  it('disables and enables with the actions the Edge Function expects', async () => {
    const { store, invoke } = fixture(() => ({ data: { ok: true }, error: null }))

    expect(await store.setDisabled(' Ana ', true)).toBeUndefined()
    expect(invoke).toHaveBeenLastCalledWith('panel-users', {
      body: { action: 'disable', username: 'ana' },
    })

    await store.setDisabled('Ana', false)
    expect(invoke).toHaveBeenLastCalledWith('panel-users', {
      body: { action: 'enable', username: 'ana' },
    })
  })

  it("shows the function's own message from a FunctionsHttpError", async () => {
    const { store } = failing({
      context: { json: async () => ({ error: 'Ya existe una cuenta con ese usuario.' }) },
    })
    await expect(store.create('vendedor')).rejects.toThrow('Ya existe una cuenta con ese usuario.')
  })

  it('falls back to the action message when the error body has none or cannot be read', async () => {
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

describe('Panel contract: auth, Edge Function and dev mock agree', () => {
  it('defines the panel domain once and builds the same emails', () => {
    expect(authSource).toContain(`export const PANEL_DOMAIN = '${PANEL_DOMAIN}'`)
    expect(edgeFunction).toContain(`const DOMAIN = '${PANEL_DOMAIN}'`)
    expect(devMock).toContain(`@${PANEL_DOMAIN}`)
  })

  it('defines the username rule once and mirrors it in both adapters', () => {
    expect(authSource).toContain(`export const PANEL_USERNAME = ${PANEL_USERNAME}`)
    expect(SELLER_USERNAME).toBe(PANEL_USERNAME)
    expect(edgeFunction).toContain(`const USERNAME = ${PANEL_USERNAME}`)
    expect(devMock).toContain(PANEL_USERNAME.toString())
  })

  it('normalizes before validating and keeps the same boundaries', () => {
    expect(normalizePanelUsername('  Vendedor_1 ')).toBe('vendedor_1')
    expect(PANEL_USERNAME.test(normalizePanelUsername(' Vendedor_1 '))).toBe(true)
    expect(PANEL_USERNAME.test('a')).toBe(false)
    expect(PANEL_USERNAME.test('a'.repeat(40))).toBe(true)
    expect(PANEL_USERNAME.test('a'.repeat(41))).toBe(false)
    expect(PANEL_USERNAME.test('juan.perez')).toBe(false)
    expect(PANEL_USERNAME.test('Juan')).toBe(false)
  })
})
