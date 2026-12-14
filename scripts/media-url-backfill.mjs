// Rewrites stored public media URLs from Supabase Storage to the Cloudflare
// media origin (#102), or back with --reverse. Covers products.images /
// contents / videos, price_list_items.image and every string inside
// site_settings.value (hero slides, client logos). Storage objects are not
// touched, so rolling back is this same script with --reverse plus removing
// VITE_MEDIA_ORIGIN from the deployment.
//
//   node scripts/media-url-backfill.mjs --dry-run    # counts only (default)
//   node scripts/media-url-backfill.mjs --apply      # needs SUPABASE_SERVICE_ROLE_KEY
//   node scripts/media-url-backfill.mjs --reverse --apply
//
// Env: VITE_MEDIA_ORIGIN (the R2 public origin), SUPABASE_URL or
// VITE_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY for --apply.
import fs from 'node:fs'

export const supabaseMediaPrefix = (supabaseOrigin) =>
  `${supabaseOrigin.replace(/\/+$/, '')}/storage/v1/object/public/`
export const r2MediaPrefix = (mediaOrigin) => `${mediaOrigin.replace(/\/+$/, '')}/media/`

/** Deep-rewrite every string a JSON value carries; returns the new value and the replacement count. */
export function rewriteMediaValue(value, fromPrefix, toPrefix) {
  if (typeof value === 'string') {
    return value.startsWith(fromPrefix)
      ? { value: toPrefix + value.slice(fromPrefix.length), replacements: 1 }
      : { value, replacements: 0 }
  }
  if (Array.isArray(value)) {
    let replacements = 0
    const rewritten = value.map((entry) => {
      const result = rewriteMediaValue(entry, fromPrefix, toPrefix)
      replacements += result.replacements
      return result.value
    })
    return { value: rewritten, replacements }
  }
  if (value && typeof value === 'object') {
    let replacements = 0
    const rewritten = {}
    for (const [key, entry] of Object.entries(value)) {
      const result = rewriteMediaValue(entry, fromPrefix, toPrefix)
      replacements += result.replacements
      rewritten[key] = result.value
    }
    return { value: rewritten, replacements }
  }
  return { value, replacements: 0 }
}

export function parseArgs(argv) {
  const options = { apply: false, reverse: false }
  for (const arg of argv) {
    if (arg === '--apply') {
      options.apply = true
    } else if (arg === '--reverse') {
      options.reverse = true
    } else if (arg === '--dry-run') {
      options.apply = false
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  return options
}

function envFileValue(name) {
  try {
    const text = fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    return text.match(new RegExp(`^${name}=(.+)$`, 'm'))?.[1]?.replaceAll(/^["']|["']$/g, '')
  } catch {
    return undefined
  }
}

async function fetchRows(fetchImpl, supabaseUrl, key, table, columns) {
  const rows = []
  for (let offset = 0; ; offset += 1000) {
    const response = await fetchImpl(
      `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/${table}?select=${columns}&limit=1000&offset=${offset}`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } },
    )
    if (!response.ok) {
      throw new Error(`Reading ${table} failed: ${response.status}`)
    }
    const page = await response.json()
    rows.push(...page)
    if (page.length < 1000) {
      return rows
    }
  }
}

async function patchRow(fetchImpl, supabaseUrl, key, table, idColumn, id, fields) {
  const response = await fetchImpl(
    `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/${table}?${idColumn}=eq.${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify(fields),
    },
  )
  if (!response.ok) {
    throw new Error(`Updating ${table} ${id} failed: ${response.status}`)
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const mediaOrigin = process.env.VITE_MEDIA_ORIGIN || envFileValue('VITE_MEDIA_ORIGIN')
  const supabaseUrl =
    process.env.SUPABASE_URL ||
    envFileValue('SUPABASE_URL') ||
    envFileValue('VITE_PUBLIC_SUPABASE_URL')
  if (!mediaOrigin) {
    throw new Error(
      'Set VITE_MEDIA_ORIGIN to the Cloudflare media origin (e.g. the workers.dev URL).',
    )
  }
  if (!supabaseUrl) {
    throw new Error('Set SUPABASE_URL or VITE_PUBLIC_SUPABASE_URL.')
  }
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const readKey =
    serviceKey || process.env.SUPABASE_ANON_KEY || envFileValue('VITE_PUBLIC_SUPABASE_ANON_KEY')
  if (!readKey) {
    throw new Error('Set SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY.')
  }
  if (options.apply && !serviceKey) {
    throw new Error('--apply needs SUPABASE_SERVICE_ROLE_KEY.')
  }
  const supabasePrefix = supabaseMediaPrefix(supabaseUrl)
  const r2Prefix = r2MediaPrefix(mediaOrigin)
  const [fromPrefix, toPrefix] = options.reverse
    ? [r2Prefix, supabasePrefix]
    : [supabasePrefix, r2Prefix]
  const fetchImpl = fetch
  let total = 0

  const applyFields = async (table, idColumn, id, fields) => {
    if (options.apply) {
      await patchRow(fetchImpl, supabaseUrl, serviceKey, table, idColumn, id, fields)
    }
  }

  for (const product of await fetchRows(
    fetchImpl,
    supabaseUrl,
    readKey,
    'products',
    'id,images,contents,videos',
  )) {
    const fields = {}
    for (const column of ['images', 'contents', 'videos']) {
      const result = rewriteMediaValue(product[column] ?? [], fromPrefix, toPrefix)
      total += result.replacements
      if (result.replacements) {
        fields[column] = result.value
      }
    }
    if (Object.keys(fields).length) {
      await applyFields('products', 'id', product.id, fields)
    }
  }
  const productCount = total

  let itemCount = 0
  for (const item of await fetchRows(
    fetchImpl,
    supabaseUrl,
    readKey,
    'price_list_items',
    'id,image',
  )) {
    const result = rewriteMediaValue(item.image ?? '', fromPrefix, toPrefix)
    itemCount += result.replacements
    if (result.replacements) {
      await applyFields('price_list_items', 'id', item.id, { image: result.value })
    }
  }

  let settingsCount = 0
  for (const setting of await fetchRows(
    fetchImpl,
    supabaseUrl,
    readKey,
    'site_settings',
    'key,value',
  )) {
    const result = rewriteMediaValue(setting.value, fromPrefix, toPrefix)
    settingsCount += result.replacements
    if (result.replacements) {
      await applyFields('site_settings', 'key', setting.key, { value: result.value })
    }
  }

  console.log(
    `${options.apply ? 'Applied' : 'Dry run'} (${options.reverse ? 'R2 -> Supabase' : 'Supabase -> R2'}): ` +
      `${productCount} product URLs, ${itemCount} price-list images, ${settingsCount} site-setting URLs rewritten.`,
  )
  if (!options.apply) {
    console.log('Re-run with --apply (and SUPABASE_SERVICE_ROLE_KEY) to write these changes.')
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
