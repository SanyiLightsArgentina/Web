// Copies the production data from Supabase into a Cloudflare D1 database (#104,
// #105) and checks every row it wrote. Supabase is only read. Running it again
// replaces the copied tables with a fresh snapshot, but never the passwords of
// panel accounts D1 already has.
//
//   node scripts/supabase-to-d1.mjs --env staging --dry-run
//   node scripts/supabase-to-d1.mjs --env staging --passwords-out ~/sanyi-staging.txt
//   node scripts/supabase-to-d1.mjs --env staging --verify
//
// Supabase Auth hashes cannot become PBKDF2 ones, so an account new to D1 gets a
// new password, written once to --passwords-out (mode 600).
//
// It refuses a D1 that recorded activity of its own, because that database is
// already serving the site; --force overwrites it anyway.
//
// Env: SUPABASE_URL (or VITE_PUBLIC_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY,
// CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID.
import fs from 'node:fs'
import { generatePassword, hashPassword } from '../apps/api/src/auth.js'
import { d1Query } from './d1.mjs'
import { r2MediaPrefix, rewriteMediaValue } from './media-url-backfill.mjs'

const PANEL_DOMAIN = 'panel.sanyilights.invalid'
const PAGE = 1000
const CHUNK = 500
const PRODUCTION_MEDIA = r2MediaPrefix('https://sanyi-api.husseymarcos.workers.dev')
const STAGING_MEDIA = r2MediaPrefix('https://sanyi-api-staging.husseymarcos.workers.dev')

const same = (value) => value
const flag = (value) => (value ? 1 : 0)
const json = (value) => JSON.stringify(value ?? [])
/** D1 compares timestamps as text, so they must look like Date#toISOString. */
const time = (value) => (value === null ? null : new Date(value).toISOString())

/** Every copied table: its columns in D1, how each value converts, and its key. */
export const TABLES = {
  categories: { key: ['id'], columns: { id: same, name: same, created_at: time } },
  products: {
    key: ['id'],
    columns: {
      id: same,
      model: same,
      description: same,
      images: json,
      contents: json,
      videos: json,
      new: flag,
      created_at: time,
      updated_at: time,
      technical_description: same,
      category_id: same,
    },
  },
  site_settings: {
    key: ['key'],
    columns: { key: same, value: (value) => JSON.stringify(value), updated_at: time },
  },
  price_list_items: {
    key: ['id'],
    columns: {
      id: same,
      sort: same,
      sector: same,
      family: same,
      name: same,
      model: same,
      price: same,
      is_new: flag,
      image: same,
      updated_at: time,
      price_per: same,
      pack_type: same,
      pack_qty: same,
      pack_area: same,
    },
  },
  price_list_links: {
    key: ['id'],
    columns: {
      id: same,
      token: same,
      label: same,
      created_at: time,
      revoked_at: time,
      expires_at: time,
      invalidated: flag,
      created_by: same,
      seller: same,
    },
  },
  price_list_settings: { key: ['id'], columns: { id: same, updated_on: same, sectors: json } },
  site_events: {
    key: ['id'],
    columns: {
      id: same,
      created_at: time,
      kind: same,
      source: same,
      product_id: same,
      item_id: same,
      query: same,
      results: same,
      link_id: same,
      session_id: same,
      page: same,
      channel: same,
      item_label: same,
      from_panel: flag,
    },
  },
  web_vitals_daily: {
    key: ['day', 'route', 'release', 'renderer', 'metric', 'attribution'],
    columns: {
      day: same,
      route: same,
      release: same,
      renderer: same,
      metric: same,
      attribution: same,
      samples: same,
      buckets: json,
    },
  },
}

/** A Supabase row as D1 stores it. */
export function toD1Row(table, row) {
  return Object.fromEntries(
    Object.entries(TABLES[table].columns).map(([column, convert]) => {
      if (!(column in row)) {
        throw new Error(`${table}.${column} is missing in Supabase`)
      }
      return [column, convert(row[column])]
    }),
  )
}

export function toD1User(user, now = Date.now()) {
  return {
    id: user.id,
    username: user.app_metadata.username || user.email.split('@')[0],
    role: user.app_metadata.role,
    disabled: flag(user.banned_until && Date.parse(user.banned_until) > now),
    created_at: time(user.created_at),
    last_sign_in_at: time(user.last_sign_in_at ?? null),
  }
}

/** The whole dataset, read from Supabase with the service-role key. */
export async function readSupabase(url, serviceKey, fetchImpl = fetch) {
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }
  const get = async (path, extra = {}) => {
    const response = await fetchImpl(`${url}${path}`, { headers: { ...headers, ...extra } })
    if (!response.ok) {
      throw new Error(`Reading ${path} failed: ${response.status}`)
    }
    return response
  }
  const snapshot = {}
  for (const [table, { key }] of Object.entries(TABLES)) {
    const rows = []
    let total
    do {
      const response = await get(
        `/rest/v1/${table}?select=*&order=${key.join(',')}&limit=${PAGE}&offset=${rows.length}`,
        { Prefer: 'count=exact' },
      )
      total = Number(response.headers.get('content-range').split('/')[1])
      const page = await response.json()
      if (!page.length && rows.length < total) {
        throw new Error(`${table} ended at ${rows.length} of ${total} rows`)
      }
      rows.push(...page)
    } while (rows.length < total)
    snapshot[table] = rows.map((row) => toD1Row(table, row))
  }
  snapshot.users = []
  for (let page = 1; ; page++) {
    const { users } = await (await get(`/auth/v1/admin/users?page=${page}&per_page=200`)).json()
    snapshot.users.push(
      ...users
        .filter(
          (user) =>
            user.email?.endsWith(`@${PANEL_DOMAIN}`) &&
            ['admin', 'seller'].includes(user.app_metadata?.role),
        )
        .map((user) => toD1User(user)),
    )
    if (users.length < 200) {
      return snapshot
    }
  }
}

const stagingMedia = (row, column) => ({
  ...row,
  [column]: JSON.stringify(
    rewriteMediaValue(JSON.parse(row[column]), PRODUCTION_MEDIA, STAGING_MEDIA).value,
  ),
})

/** Staging serves its own copy of the media, so its panel can retire files safely. */
export function withStagingMedia(snapshot) {
  return {
    ...snapshot,
    products: snapshot.products.map((row) =>
      ['images', 'contents', 'videos'].reduce(stagingMedia, row),
    ),
    site_settings: snapshot.site_settings.map((row) => stagingMedia(row, 'value')),
    price_list_items: snapshot.price_list_items.map((row) => ({
      ...row,
      image: rewriteMediaValue(row.image, PRODUCTION_MEDIA, STAGING_MEDIA).value,
    })),
  }
}

/** How many events D1 recorded itself: any means it is already serving visitors. */
export async function ownActivity(query, snapshot) {
  const copied = new Set(snapshot.site_events.map((row) => `${row.id} ${row.created_at}`))
  const events = await query('SELECT id, created_at FROM site_events')
  return events.filter((row) => !copied.has(`${row.id} ${row.created_at}`)).length
}

/** Replaces the copied tables. Resolves to the accounts that are new to D1, with their passwords. */
export async function writeD1(query, snapshot) {
  for (const [table, { columns }] of Object.entries(TABLES)) {
    const names = Object.keys(columns)
    const values = names.map((name) => `value->>'${name}'`)
    await query(`DELETE FROM ${table}`)
    for (let i = 0; i < snapshot[table].length; i += CHUNK) {
      await query(
        `INSERT INTO ${table} (${names.join(', ')}) SELECT ${values.join(', ')} FROM json_each(?)`,
        [JSON.stringify(snapshot[table].slice(i, i + CHUNK))],
      )
    }
  }

  const known = new Set((await query('SELECT id FROM users')).map((row) => row.id))
  const issued = []
  for (const user of snapshot.users) {
    let passwordHash = null
    if (!known.has(user.id)) {
      const password = generatePassword()
      passwordHash = await hashPassword(password)
      issued.push({ username: user.username, role: user.role, password })
    }
    await query(
      `INSERT INTO users (id, username, role, disabled, created_at, last_sign_in_at, password_hash)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, coalesce(?7, ''))
       ON CONFLICT (id) DO UPDATE SET username = ?2, role = ?3, disabled = ?4`,
      [
        user.id,
        user.username,
        user.role,
        user.disabled,
        user.created_at,
        user.last_sign_in_at,
        passwordHash,
      ],
    )
  }
  await query('DELETE FROM users WHERE id NOT IN (SELECT value FROM json_each(?))', [
    JSON.stringify(snapshot.users.map((user) => user.id)),
  ])
  return issued
}

/** Compares every value of every table; resolves to `{ table, rows, problems }` per table. */
export async function verifyD1(query, snapshot) {
  const tables = {
    ...TABLES,
    users: { key: ['id'], columns: { id: same, username: same, role: same, disabled: same } },
  }
  const reports = []
  for (const [table, { key, columns }] of Object.entries(tables)) {
    const names = Object.keys(columns)
    const text = (row) => JSON.stringify(names.map((name) => row[name]))
    const id = (row) => key.map((name) => row[name]).join(' | ')
    const stored = new Map()
    for (let offset = 0; ; offset += PAGE) {
      const page = await query(
        `SELECT ${names.join(', ')} FROM ${table} ORDER BY ${key.join(', ')} LIMIT ${PAGE} OFFSET ${offset}`,
      )
      for (const row of page) {
        stored.set(id(row), text(row))
      }
      if (page.length < PAGE) {
        break
      }
    }
    const problems = []
    for (const row of snapshot[table]) {
      if (stored.get(id(row)) !== text(row)) {
        problems.push(`${stored.has(id(row)) ? 'differs' : 'missing'}: ${id(row)}`)
      }
      stored.delete(id(row))
    }
    problems.push(...[...stored.keys()].map((extra) => `extra: ${extra}`))
    reports.push({ table, rows: snapshot[table].length, problems })
  }
  return reports
}

export function parseArgs(argv) {
  const options = { env: null, dryRun: false, verify: false, force: false, passwordsOut: null }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--env') {
      options.env = argv[++i]
    } else if (arg === '--passwords-out') {
      options.passwordsOut = argv[++i]
    } else if (arg === '--dry-run') {
      options.dryRun = true
    } else if (arg === '--verify') {
      options.verify = true
    } else if (arg === '--force') {
      options.force = true
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  if (!['staging', 'production'].includes(options.env)) {
    throw new Error('--env must be staging or production')
  }
  if (!options.dryRun && !options.verify && !options.passwordsOut) {
    throw new Error('--passwords-out <file> is required: new accounts get a new password.')
  }
  return options
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const url = process.env.SUPABASE_URL || process.env.VITE_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) {
    throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.')
  }
  const source = await readSupabase(url.replace(/\/+$/, ''), serviceKey)
  const snapshot = options.env === 'staging' ? withStagingMedia(source) : source
  if (options.dryRun) {
    for (const [table, rows] of Object.entries(snapshot)) {
      console.log(`${table}: ${rows.length} rows`)
    }
    return
  }
  const query = d1Query(options.env)
  if (!options.verify) {
    const own = await ownActivity(query, snapshot)
    if (own && !options.force) {
      throw new Error(
        `D1 ${options.env} recorded ${own} events of its own, so it may be live. --force replaces its data.`,
      )
    }
    // Opened before writing: a password that cannot be saved must not be issued.
    const file = fs.openSync(options.passwordsOut, 'a', 0o600)
    const issued = await writeD1(query, snapshot)
    for (const { username, role, password } of issued) {
      fs.writeSync(file, `${options.env}\t${username}\t${role}\t${password}\n`)
    }
    fs.closeSync(file)
    console.log(`New passwords for ${issued.length} accounts in ${options.passwordsOut}`)
  }
  for (const { table, rows, problems } of await verifyD1(query, snapshot)) {
    console.log(`${problems.length ? 'DRIFT' : 'ok   '} ${table}: ${rows} rows`)
    for (const problem of problems.slice(0, 20)) {
      console.log(`  ${problem}`)
    }
    if (problems.length) {
      process.exitCode = 1
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    await main()
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
