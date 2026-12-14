import { describe, expect, it } from 'bun:test'
import {
  PANEL_USERNAME,
  cookieValue,
  generatePassword,
  hashPassword,
  normalizePanelUsername,
  signSession,
  verifyPassword,
  verifySession,
} from './auth.js'

describe('panel password hashing (#103)', () => {
  it('verifies the right password and rejects wrong or malformed hashes', async () => {
    const stored = await hashPassword('correct horse battery staple')
    expect(stored.startsWith('pbkdf2-sha256$100000$')).toBe(true)
    expect(await verifyPassword('correct horse battery staple', stored)).toBe(true)
    expect(await verifyPassword('wrong', stored)).toBe(false)
    expect(await verifyPassword('correct horse battery staple', 'not-a-hash')).toBe(false)
    expect(await verifyPassword('x', 'pbkdf2-sha256$abc$aa$bb')).toBe(false)
    expect(await verifyPassword('x', '')).toBe(false)
  })

  it('salts every hash differently', async () => {
    const first = await hashPassword('same-password')
    const second = await hashPassword('same-password')
    expect(first).not.toBe(second)
    expect(await verifyPassword('same-password', first)).toBe(true)
    expect(await verifyPassword('same-password', second)).toBe(true)
  })

  it('generates base64url one-time passwords', () => {
    const password = generatePassword()
    expect(password).toMatch(/^[A-Za-z0-9_-]{16}$/)
    expect(generatePassword()).not.toBe(password)
  })
})

describe('signed panel sessions (#103)', () => {
  it('round-trips a session and rejects tampering, wrong secrets, and expiry', async () => {
    const now = 1_700_000_000
    const value = await signSession('user-1', 'test-secret', now)
    expect(await verifySession(value, 'test-secret', now)).toBe('user-1')
    expect(await verifySession(value, 'other-secret', now)).toBeNull()
    expect(await verifySession(value.replace('user-1', 'user-2'), 'test-secret', now)).toBeNull()
    expect(await verifySession(value, 'test-secret', now + 8 * 24 * 60 * 60)).toBeNull()
    expect(await verifySession('v1.only', 'test-secret', now)).toBeNull()
    expect(await verifySession(value, '', now)).toBeNull()
    expect(await verifySession(null, 'test-secret', now)).toBeNull()
  })

  it('reads cookie values out of a Cookie header', () => {
    expect(cookieValue('a=1; sanyi_session=v1.x.y.z; b=2', 'sanyi_session')).toBe('v1.x.y.z')
    expect(cookieValue('a=1', 'sanyi_session')).toBeNull()
    expect(cookieValue(null, 'sanyi_session')).toBeNull()
    expect(cookieValue('sanyi_session=', 'sanyi_session')).toBeNull()
  })
})

describe('panel username rules (#103)', () => {
  it('mirrors the frontend rule and normalization', () => {
    expect(normalizePanelUsername('  Juan.Perez ')).toBe('juan.perez')
    expect(PANEL_USERNAME.test(normalizePanelUsername('Juan_1-2'))).toBe(true)
    expect(PANEL_USERNAME.test('a')).toBe(false)
    expect(PANEL_USERNAME.test('with space')).toBe(false)
    expect(PANEL_USERNAME.test('x'.repeat(41))).toBe(false)
  })
})
