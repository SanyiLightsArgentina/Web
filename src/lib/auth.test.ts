import { describe, expect, it, vi } from 'bun:test'
import { createSupabaseAdminAuth, getPanelUser } from './auth'

describe('getPanelUser', () => {
  it('accepts sellers, with their own role', () => {
    expect(getPanelUser({ id: 'u5', app_metadata: { role: 'seller', username: 'juan' } })).toEqual({
      id: 'u5',
      username: 'juan',
      role: 'seller',
    })
  })

  it('rejects anonymous users and unknown roles', () => {
    expect(getPanelUser(null)).toBeNull()
    expect(getPanelUser({ id: 'u2', app_metadata: { role: 'editor' } })).toBeNull()
    expect(getPanelUser({ id: 'u3', app_metadata: {} })).toBeNull()
  })

  it('reads the role and username from app_metadata', () => {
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

  it('does not trust user_metadata', () => {
    const user = {
      id: 'u4',
      app_metadata: {},
      user_metadata: { role: 'admin' },
    }
    expect(getPanelUser(user)).toBeNull()
  })
})

describe('createSupabaseAdminAuth', () => {
  it('rejects invalid usernames before calling Supabase', async () => {
    const signInWithPassword = vi.fn()
    const client: any = { auth: { signInWithPassword } }
    const auth = createSupabaseAdminAuth(client)
    await expect(auth.authenticate('bad user!', 'pw')).rejects.toThrow('Credenciales incorrectas')
    expect(signInWithPassword).not.toHaveBeenCalled()
  })

  it('normalizes username to internal email and rejects non-admin accounts after signing out', async () => {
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

  it('observes auth state changes and unsubscribes cleanly', () => {
    const unsubscribe = vi.fn()
    let listener:
      | ((
          event: string,
          session: {
            user: { id: string; app_metadata: { role?: string; username?: string } }
          } | null,
        ) => void)
      | undefined
    const client: any = {
      auth: {
        onAuthStateChange: (cb: typeof listener) => {
          listener = cb
          return { data: { subscription: { unsubscribe } } }
        },
      },
    }
    const auth = createSupabaseAdminAuth(client)
    const seen: Array<unknown> = []
    const stop = auth.observe((user) => seen.push(user))

    listener?.('SIGNED_IN', {
      user: { id: 'u1', app_metadata: { role: 'admin', username: 'sanyi' } },
    })
    listener?.('SIGNED_OUT', null)
    stop()

    expect(seen).toEqual([{ id: 'u1', username: 'sanyi', role: 'admin' }, null])
    expect(unsubscribe).toHaveBeenCalledOnce()
  })
})
