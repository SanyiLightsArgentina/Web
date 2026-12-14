// Panel authentication (#103): PBKDF2-SHA256 password hashes and signed
// HttpOnly session cookies. Username/role rules mirror src/lib/auth.ts
// (PANEL_USERNAME, roles admin/seller); disabled accounts cannot sign in
// and their sessions stop validating, while their price-list links keep
// working until expiry — same as the Supabase ban behaviour.
import { eq } from 'drizzle-orm'
import { users } from './schema.js'

export const PANEL_USERNAME = /^[a-z0-9_-]{2,40}$/

/** Trims and lowercases what someone typed, before either validating or sending it. */
export function normalizePanelUsername(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
}
export const SESSION_COOKIE = 'sanyi_session'
const SESSION_SECONDS = 7 * 24 * 60 * 60
const PBKDF2_ITERATIONS = 100_000

const encoder = new TextEncoder()

function base64Url(bytes) {
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

function fromBase64Url(text) {
  const padded = text
    .replaceAll('-', '+')
    .replaceAll('_', '/')
    .padEnd(Math.ceil(text.length / 4) * 4, '=')
  const binary = atob(padded)
  return Uint8Array.from(binary, (char) => char.codePointAt(0))
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) {
    return false
  }
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i]
  }
  return diff === 0
}

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256,
  )
  return new Uint8Array(bits)
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const hash = await derive(password, salt, PBKDF2_ITERATIONS)
  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${base64Url(salt)}$${base64Url(hash)}`
}

export async function verifyPassword(password, stored) {
  const [scheme, iterationsText, saltText, hashText] = String(stored ?? '').split('$')
  const iterations = Number(iterationsText)
  if (
    scheme !== 'pbkdf2-sha256' ||
    !Number.isInteger(iterations) ||
    iterations < 1 ||
    !saltText ||
    !hashText
  ) {
    return false
  }
  try {
    const expected = fromBase64Url(hashText)
    const actual = await derive(password, fromBase64Url(saltText), iterations)
    return timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

/** A one-time panel password, same shape the panel-users Edge Function issued. */
export function generatePassword() {
  return base64Url(crypto.getRandomValues(new Uint8Array(12)))
}

async function hmac(secret, value) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value)))
}

export async function signSession(userId, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  const payload = `${userId}.${nowSeconds + SESSION_SECONDS}`
  return `v1.${payload}.${base64Url(await hmac(secret, payload))}`
}

export async function verifySession(value, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!secret || typeof value !== 'string') {
    return null
  }
  const [, userId, expiresText, signature] = value.split('.')
  if (!userId || !signature) {
    return null
  }
  const expires = Number(expiresText)
  if (!Number.isInteger(expires) || expires <= nowSeconds) {
    return null
  }
  try {
    const expected = await hmac(secret, `${userId}.${expiresText}`)
    return timingSafeEqual(fromBase64Url(signature), expected) ? userId : null
  } catch {
    return null
  }
}

export function sessionCookie(value) {
  return `${SESSION_COOKIE}=${value}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${SESSION_SECONDS}`
}

export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0`
}

export function cookieValue(header, name) {
  if (!header) {
    return null
  }
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) {
      return rest.join('=') || null
    }
  }
  return null
}

/** The signed-in panel user for a request, or null. Disabled accounts never resolve. */
export async function panelUserFromRequest(request, env, db) {
  const userId = await verifySession(
    cookieValue(request.headers.get('Cookie'), SESSION_COOKIE),
    env.SESSION_SECRET,
  )
  if (!userId) {
    return null
  }
  const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  if (!row || row.disabled) {
    return null
  }
  return { id: row.id, username: row.username, role: row.role }
}

export function toPanelUser(row) {
  return { id: row.id, username: row.username, role: row.role }
}
