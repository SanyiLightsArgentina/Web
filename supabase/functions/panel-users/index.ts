// Seller accounts, managed by admins from the panel (Vendedores).
//
// Creating Auth users needs the service-role key, which must never reach the browser, so the
// panel calls this function instead. It runs on Supabase with SUPABASE_SERVICE_ROLE_KEY,
// accepts only callers whose session has app_metadata.role = 'admin', and only ever touches
// seller accounts: admins are still managed with scripts/panel-user.mjs.
//
// Deploy: supabase functions deploy panel-users --project-ref yxldaywdnpzpfeftctpr
import { createClient } from 'npm:@supabase/supabase-js@2'

const DOMAIN = 'panel.sanyilights.invalid'
const USERNAME = /^[a-z0-9_-]{2,40}$/
const FOREVER = '876000h'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })
}

function password() {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
}

interface AuthUser {
  id: string
  email?: string
  created_at: string
  last_sign_in_at?: string | null
  banned_until?: string | null
  app_metadata: Record<string, unknown>
}

function toSeller(user: AuthUser) {
  return {
    id: user.id,
    username: String(user.app_metadata.username ?? user.email?.split('@')[0] ?? ''),
    created_at: user.created_at,
    last_sign_in_at: user.last_sign_in_at ?? null,
    disabled: Boolean(user.banned_until && new Date(user.banned_until) > new Date()),
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: cors })
  }
  if (request.method !== 'POST') {
    return reply(405, { error: 'Method not allowed' })
  }
  const admin = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } },
  )

  // Only a signed-in admin may call this.
  const token = request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? ''
  const { data: caller } = await admin.auth.getUser(token)
  if (caller.user?.app_metadata?.role !== 'admin') {
    return reply(403, { error: 'Admin session required' })
  }

  const body = await request.json().catch(() => ({}))
  const action = String(body.action ?? '')
  const username = String(body.username ?? '')
    .trim()
    .toLowerCase()

  const sellers = async (): Promise<Array<AuthUser>> => {
    const found: Array<AuthUser> = []
    for (let page = 1; ; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 })
      if (error) {
        throw error
      }
      found.push(
        ...(data.users as Array<AuthUser>).filter(
          (user) => user.email?.endsWith(`@${DOMAIN}`) && user.app_metadata?.role === 'seller',
        ),
      )
      if (data.users.length < 200) {
        return found
      }
    }
  }
  const findSeller = async () =>
    (await sellers()).find((user) => user.email === `${username}@${DOMAIN}`)

  try {
    if (action === 'list') {
      const list = (await sellers()).map(toSeller)
      return reply(
        200,
        list.sort((a, b) => a.username.localeCompare(b.username)),
      )
    }
    if (!USERNAME.test(username)) {
      return reply(400, {
        error: 'El usuario debe tener de 2 a 40 letras minúsculas, números, "-" o "_".',
      })
    }
    if (action === 'create') {
      const secret = password()
      const { data, error } = await admin.auth.admin.createUser({
        email: `${username}@${DOMAIN}`,
        password: secret,
        email_confirm: true,
        app_metadata: { role: 'seller', username },
      })
      if (error) {
        const taken = /already|registered|exists/i.test(error.message)
        return reply(taken ? 409 : 500, {
          error: taken ? 'Ya existe una cuenta con ese usuario.' : 'No se pudo crear la cuenta.',
        })
      }
      return reply(200, { seller: toSeller(data.user as AuthUser), password: secret })
    }
    const seller = await findSeller()
    if (!seller) {
      return reply(404, { error: 'No existe un vendedor con ese usuario.' })
    }
    if (action === 'reset') {
      const secret = password()
      const { error } = await admin.auth.admin.updateUserById(seller.id, { password: secret })
      if (error) {
        throw error
      }
      return reply(200, { password: secret })
    }
    if (action === 'disable' || action === 'enable') {
      const { error } = await admin.auth.admin.updateUserById(seller.id, {
        ban_duration: action === 'disable' ? FOREVER : 'none',
      })
      if (error) {
        throw error
      }
      return reply(200, { ok: true })
    }
    return reply(400, { error: 'Acción desconocida.' })
  } catch (error) {
    console.error(error)
    return reply(500, { error: 'No se pudo completar la acción.' })
  }
})
