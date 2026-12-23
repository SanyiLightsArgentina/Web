// Transition auth for media writes (#102): the panel still signs in through
// Supabase Auth, so the Worker validates the caller's Supabase access token
// against Supabase Auth itself and requires an admin panel user. The Worker's own
// panel session is accepted too (worker.js); this half goes away in #109.

export async function supabaseAdminFromRequest(
  request,
  { supabaseUrl, anonKey, fetchImpl = fetch } = {},
) {
  if (!supabaseUrl || !anonKey) {
    return null
  }
  const authorization = request.headers.get('Authorization') ?? ''
  const token = /^Bearer\s+(.+)$/i.exec(authorization)?.[1]?.trim()
  if (!token) {
    return null
  }
  let user
  try {
    const response = await fetchImpl(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
    })
    if (!response.ok) {
      return null
    }
    user = await response.json()
  } catch {
    return null
  }
  if (!user || typeof user !== 'object' || user.app_metadata?.role !== 'admin') {
    return null
  }
  return {
    id: typeof user.id === 'string' ? user.id : '',
    username:
      typeof user.app_metadata?.username === 'string' && user.app_metadata.username
        ? user.app_metadata.username
        : 'admin',
    role: 'admin',
  }
}
