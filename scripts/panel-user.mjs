// Creates and manages panel accounts (admins and sellers) through the Supabase Auth admin API.
// Needs the service-role key, so it runs only from a trusted machine, never from the site.
//
//   SUPABASE_SERVICE_ROLE_KEY=... node scripts/panel-user.mjs create juan seller
//   SUPABASE_SERVICE_ROLE_KEY=... node scripts/panel-user.mjs reset juan
//   SUPABASE_SERVICE_ROLE_KEY=... node scripts/panel-user.mjs disable juan
//   SUPABASE_SERVICE_ROLE_KEY=... node scripts/panel-user.mjs enable juan
//   SUPABASE_SERVICE_ROLE_KEY=... node scripts/panel-user.mjs list
//
// The project URL comes from SUPABASE_URL or VITE_PUBLIC_SUPABASE_URL in .env.local.
// create and reset print a new random password once; send it to the person privately.
import crypto from 'node:crypto'
import fs from 'node:fs'

const ROLES = ['admin', 'seller']
const DOMAIN = 'panel.sanyilights.invalid'

function projectUrl() {
  if (process.env.SUPABASE_URL) {
    return process.env.SUPABASE_URL
  }
  try {
    const text = fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    return text
      .match(/^VITE_PUBLIC_SUPABASE_URL=(.+)$/m)?.[1]
      .trim()
      .replaceAll(/^["']|["']$/g, '')
  } catch {
    return undefined
  }
}

function usage(message) {
  console.error(message)
  console.error(
    'Usage: node scripts/panel-user.mjs create <user> <admin|seller> | reset|disable|enable <user> | list',
  )
  process.exit(1)
}

const [command, username, role] = process.argv.slice(2)
const url = projectUrl()?.replace(/\/$/, '')
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  usage('Set SUPABASE_SERVICE_ROLE_KEY, and SUPABASE_URL unless .env.local has the project URL.')
}
if (command !== 'list' && !/^[a-z0-9_-]+$/.test(username ?? '')) {
  usage('The username may only use lowercase letters, numbers, "-" and "_".')
}

async function auth(path, method = 'GET', body) {
  const response = await fetch(`${url}/auth/v1/admin/${path}`, {
    method,
    headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(`${method} ${path}: ${response.status} ${data?.msg ?? data?.message ?? ''}`)
  }
  return data
}

async function panelUsers() {
  const users = []
  for (let page = 1; ; page++) {
    const data = await auth(`users?page=${page}&per_page=200`)
    users.push(...data.users)
    if (data.users.length < 200) {
      return users.filter((user) => user.email?.endsWith(`@${DOMAIN}`))
    }
  }
}

async function find(name) {
  const user = (await panelUsers()).find((entry) => entry.email === `${name}@${DOMAIN}`)
  if (!user) {
    throw new Error(`No panel account named "${name}".`)
  }
  return user
}

const password = () => crypto.randomBytes(12).toString('base64url')

if (command === 'create') {
  if (!ROLES.includes(role)) {
    usage('The role must be admin or seller.')
  }
  const secret = password()
  await auth('users', 'POST', {
    email: `${username}@${DOMAIN}`,
    password: secret,
    email_confirm: true,
    app_metadata: { role, username },
  })
  console.log(`Created ${role} "${username}". Password: ${secret}`)
} else if (command === 'reset') {
  const user = await find(username)
  const secret = password()
  await auth(`users/${user.id}`, 'PUT', { password: secret })
  console.log(`New password for "${username}": ${secret}`)
} else if (command === 'disable' || command === 'enable') {
  const user = await find(username)
  // Banning blocks new sign-ins at once; an open session ends when its token expires (1 h).
  await auth(`users/${user.id}`, 'PUT', {
    ban_duration: command === 'disable' ? '876000h' : 'none',
  })
  console.log(`${command === 'disable' ? 'Disabled' : 'Enabled'} "${username}".`)
} else if (command === 'list') {
  for (const user of await panelUsers()) {
    const banned = user.banned_until && new Date(user.banned_until) > new Date()
    console.log(
      `${user.app_metadata?.username ?? user.email}\t${user.app_metadata?.role ?? '-'}${banned ? '\tdisabled' : ''}`,
    )
  }
} else {
  usage(`Unknown command "${command ?? ''}".`)
}
