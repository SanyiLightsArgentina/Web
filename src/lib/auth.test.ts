import { describe, expect, it, vi } from 'bun:test'
import { createSupabaseAdminAuth, getPanelUser } from './auth'

describe('Recognizing panel accounts', () => {
  it('recognizes Seller accounts with the seller role', () => {
    expect(getPanelUser({ id: 'u5', app_metadata: { role: 'seller', username: 'juan' } })).toEqual({
      id: 'u5',
      username: 'juan',
      role: 'seller',
    })
  })

  it('denies access to anonymous visitors and unknown roles', () => {
    expect(getPanelUser(null)).toBeNull()
    expect(getPanelUser({ id: 'u2', app_metadata: { role: 'editor' } })).toBeNull()
    expect(getPanelUser({ id: 'u3', app_metadata: {} })).toBeNull()
  })

  it('reads admin role and username from trusted account metadata', () => {
    expect(getPanelUser({ id: 'u1', app_metadata: { role: 'admin' } })).toEqual({
      id: 'u1',
      username: 'admin',
      role: 'admin',
    })
    expect(getPanelUser({ id: 'u1', app_metadata: { role: 'admin', username: 'sanyi' } })).toEqual({
      id: 'u1',
      username: 'sanyi',
      role: 'admin',
    })
  })

  it('ignores self-editable profile metadata when determining panel access', () => {
    const user = {
      id: 'u4',
      app_metadata: {},
      user_metadata: { role: 'admin' },
    }
    expect(getPanelUser(user)).toBeNull()
  })
})

describe('Signing into the panel', () => {
  it('rejects malformed usernames before contacting the authentication service', async () => {
    const signInWithPassword = vi.fn()
    const client: any = { auth: { signInWithPassword } }
    const auth = createSupabaseAdminAuth(client)
    await expect(auth.authenticate('bad user!', 'pw')).rejects.toThrow('Credenciales incorrectas')
    expect(signInWithPassword).not.toHaveBeenCalled()
  })

  it('normalizes usernames on sign-in and signs out accounts without panel access', async () => {
    const signOut = vi.fn(async () => ({ error: null }))
    const signInWithPassword = vi.fn(async () => ({
      data: { user: { id: 'u2', app_metadata: { role: 'viewer' } } },
      error: null,
    }))
    const client: any = { auth: { signInWithPassword, signOut } }
    const auth = createSupabaseAdminAuth(client)

    await expect(auth.authenticate('  Admin_1 ', 'secret')).rejects.toThrow('Acceso denegado')
    expect(signInWithPassword).toHaveBeenCalledWith({
      email: 'admin_1@panel.sanyilights.invalid',
      password: 'secret',
    })
    expect(signOut).toHaveBeenCalledOnce()
  })
})
