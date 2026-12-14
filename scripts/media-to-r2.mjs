// Syncs public Supabase Storage objects into Cloudflare R2 (#102), preserving
// paths under their bucket name (`<bucket>/<path>` is the R2 key) and
// Content-Type, then verifies counts and byte sizes. Supabase objects are
// never deleted: they stay as the instant rollback for at least 7 days.
//
//   node scripts/media-to-r2.mjs --dry-run                 # list the plan (Supabase read only)
//   node scripts/media-to-r2.mjs --env staging             # copy to sanyi-media-staging
//   node scripts/media-to-r2.mjs --env production --verify # compare counts and sizes, exit 1 on drift
//
// Env: SUPABASE_URL (fallback VITE_PUBLIC_SUPABASE_URL in .env.local),
// SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY for Storage listing,
// CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID for every R2 operation.
import fs from 'node:fs'

export const MEDIA_BUCKETS = ['product-images', 'product-videos', 'product-content']
export const R2_BUCKETS = { staging: 'sanyi-media-staging', production: 'sanyi-media' }

export function parseArgs(argv) {
  const options = { env: 'production', dryRun: false, verify: false, force: false, r2Bucket: null }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--dry-run') {
      options.dryRun = true
    } else if (arg === '--verify') {
      options.verify = true
    } else if (arg === '--force') {
      options.force = true
    } else if (arg === '--env') {
      options.env = argv[++i]
    } else if (arg === '--r2-bucket') {
      options.r2Bucket = argv[++i]
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }
  if (!['staging', 'production'].includes(options.env)) {
    throw new Error('--env must be staging or production')
  }
  options.r2Bucket ??= R2_BUCKETS[options.env]
  return options
}

/** The R2 key one Storage object syncs to. */
export const r2ObjectKey = (bucket, path) => `${bucket}/${path}`

export const publicObjectUrl = (supabaseUrl, bucket, path) =>
  `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/${bucket}/${path
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`

const isFolderEntry = (entry) => entry?.id === null || entry?.id === undefined

/** Per-key drift between the source list and the R2 list ({key, size} on both sides). */
export function compareMediaObjects(source, target) {
  const targetByKey = new Map(target.map((object) => [object.key, object.size]))
  const sourceKeys = new Set(source.map((object) => object.key))
  const missing = []
  const sizeMismatch = []
  for (const object of source) {
    const targetSize = targetByKey.get(object.key)
    if (targetSize === undefined) {
      missing.push(object.key)
    } else if (object.size !== null && object.size !== undefined && object.size !== targetSize) {
      sizeMismatch.push({ key: object.key, sourceSize: object.size, targetSize })
    }
  }
  const extra = target.filter((object) => !sourceKeys.has(object.key)).map((o) => o.key)
  return { missing, sizeMismatch, extra }
}

function envFileValue(name) {
  try {
    const text = fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    return text.match(new RegExp(`^${name}=(.+)$`, 'm'))?.[1]?.replaceAll(/^["']|["']$/g, '')
  } catch {
    return undefined
  }
}

async function listStorageObjects(fetchImpl, supabaseUrl, key, bucket, prefix = '', found = []) {
  for (let offset = 0; ; offset += 1000) {
    const response = await fetchImpl(
      `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/list/${bucket}`,
      {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          prefix,
          limit: 1000,
          offset,
          sortBy: { column: 'name', order: 'asc' },
        }),
      },
    )
    if (!response.ok) {
      throw new Error(`Listing ${bucket}/${prefix} failed: ${response.status}`)
    }
    const entries = await response.json()
    for (const entry of entries) {
      if (isFolderEntry(entry)) {
        await listStorageObjects(
          fetchImpl,
          supabaseUrl,
          key,
          bucket,
          `${prefix}${entry.name}/`,
          found,
        )
      } else {
        const path = `${prefix}${entry.name}`
        found.push({
          bucket,
          path,
          key: r2ObjectKey(bucket, path),
          size: entry.metadata?.size ?? null,
          contentType: entry.metadata?.mimetype ?? null,
        })
      }
    }
    if (entries.length < 1000) {
      return found
    }
  }
}

async function listAllStorageObjects(fetchImpl, supabaseUrl, key) {
  const objects = []
  for (const bucket of MEDIA_BUCKETS) {
    objects.push(...(await listStorageObjects(fetchImpl, supabaseUrl, key, bucket)))
  }
  return objects
}

const cfObjectUrl = (accountId, r2Bucket, key) =>
  `https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/${r2Bucket}/objects/${encodeURIComponent(key)}`

/**
 * Every object under each bucket prefix. The R2 list API returns 20 objects
 * per page by default, so `per_page=1000` plus cursor continuation is
 * required or larger buckets look truncated (found live against 947 objects).
 */
export async function listR2Objects(fetchImpl, token, accountId, r2Bucket) {
  const objects = []
  for (const bucket of MEDIA_BUCKETS) {
    let cursor
    for (;;) {
      const params = new URLSearchParams({ prefix: `${bucket}/`, per_page: '1000' })
      if (cursor) {
        params.set('cursor', cursor)
      }
      const response = await fetchImpl(
        `https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/${r2Bucket}/objects?${params}`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
      const data = await response.json().catch(() => null)
      if (!response.ok || data?.success !== true) {
        throw new Error(`Listing R2 prefix ${bucket}/ failed: ${response.status}`)
      }
      objects.push(...data.result.map((object) => ({ key: object.key, size: object.size })))
      const nextCursor = data.result_info?.cursor
      if (!nextCursor || data.result_info?.is_truncated === false) {
        break
      }
      if (nextCursor === cursor) {
        throw new Error(`Listing R2 prefix ${bucket}/ repeated cursor ${nextCursor}`)
      }
      cursor = nextCursor
    }
  }
  return objects
}

async function objectSize(fetchImpl, url) {
  const response = await fetchImpl(url, { method: 'HEAD' })
  const size = Number(response.headers.get('Content-Length'))
  return response.ok && Number.isFinite(size) ? size : null
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const supabaseUrl = process.env.SUPABASE_URL || envFileValue('VITE_PUBLIC_SUPABASE_URL')
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    envFileValue('VITE_PUBLIC_SUPABASE_ANON_KEY')
  if (!supabaseUrl || !supabaseKey) {
    throw new Error(
      'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_ANON_KEY), via env or .env.local.',
    )
  }
  const token = process.env.CLOUDFLARE_API_TOKEN
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID
  const needsR2 = options.verify || !options.dryRun
  if (needsR2 && (!token || !accountId)) {
    throw new Error('Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID for R2 operations.')
  }
  const fetchImpl = fetch
  const source = await listAllStorageObjects(fetchImpl, supabaseUrl, supabaseKey)
  const sourceBytes = source.reduce((sum, object) => sum + (object.size ?? 0), 0)
  console.log(
    `Supabase Storage: ${source.length} objects, ${sourceBytes} bytes across ${MEDIA_BUCKETS.join(', ')}`,
  )

  if (options.verify) {
    const sized = []
    for (const object of source) {
      sized.push({
        ...object,
        size:
          object.size ??
          (await objectSize(fetchImpl, publicObjectUrl(supabaseUrl, object.bucket, object.path))),
      })
    }
    const target = await listR2Objects(fetchImpl, token, accountId, options.r2Bucket)
    const report = compareMediaObjects(sized, target)
    console.log(
      `R2 (${options.r2Bucket}): ${target.length} objects. Missing ${report.missing.length}, ` +
        `size mismatches ${report.sizeMismatch.length}, extra ${report.extra.length}.`,
    )
    for (const line of [...report.missing, ...report.extra]) {
      console.log(`  drift: ${line}`)
    }
    for (const mismatch of report.sizeMismatch) {
      console.log(
        `  size drift: ${mismatch.key} source ${mismatch.sourceSize} != R2 ${mismatch.targetSize}`,
      )
    }
    if (report.missing.length || report.sizeMismatch.length || report.extra.length) {
      process.exitCode = 1
    }
    return
  }

  const existing = new Map(
    options.dryRun
      ? []
      : (await listR2Objects(fetchImpl, token, accountId, options.r2Bucket)).map((object) => [
          object.key,
          object.size,
        ]),
  )
  let copied = 0
  let skipped = 0
  for (const object of source) {
    const knownSize =
      object.size ??
      (await objectSize(fetchImpl, publicObjectUrl(supabaseUrl, object.bucket, object.path)))
    if (!options.force && existing.get(object.key) === knownSize && knownSize !== null) {
      skipped++
      continue
    }
    if (options.dryRun) {
      console.log(`would copy ${object.key} (${knownSize ?? 'unknown'} bytes)`)
      copied++
      continue
    }
    const url = publicObjectUrl(supabaseUrl, object.bucket, object.path)
    const download = await fetchImpl(url)
    if (!download.ok) {
      throw new Error(`Downloading ${object.key} failed: ${download.status}`)
    }
    const upload = await fetchImpl(cfObjectUrl(accountId, options.r2Bucket, object.key), {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type':
          object.contentType || download.headers.get('Content-Type') || 'application/octet-stream',
      },
      body: download.body,
    })
    if (!upload.ok) {
      throw new Error(`Uploading ${object.key} to R2 failed: ${upload.status}`)
    }
    copied++
  }
  console.log(
    options.dryRun
      ? `Dry run: would copy ${copied} objects.`
      : `Copied ${copied} objects to ${options.r2Bucket}, skipped ${skipped} already in sync. ` +
          'Run again with --verify to confirm counts and sizes.',
  )
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    await main()
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
