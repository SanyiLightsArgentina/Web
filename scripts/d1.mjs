// Runs SQL on a deployed D1 database over the Cloudflare API, for the scripts
// that migrate data and manage panel accounts. The database IDs come from
// apps/api/wrangler.jsonc. Env: CLOUDFLARE_API_TOKEN (D1 edit) and
// CLOUDFLARE_ACCOUNT_ID.
import fs from 'node:fs'

function databaseId(env) {
  const text = fs.readFileSync(new URL('../apps/api/wrangler.jsonc', import.meta.url), 'utf8')
  const config = JSON.parse(text.replaceAll(/,(\s*[}\]])/g, '$1'))
  const id = config.env[env]?.d1_databases[0].database_id
  if (!id) {
    throw new Error('--env must be staging or production')
  }
  return id
}

/** `query(sql, params)` resolves to the rows of one statement. */
export function d1Query(env, fetchImpl = fetch) {
  const token = process.env.CLOUDFLARE_API_TOKEN
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID
  if (!token || !accountId) {
    throw new Error('Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.')
  }
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId(env)}/query`
  return async (sql, params = []) => {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql, params }),
    })
    const data = await response.json().catch(() => null)
    if (!response.ok || data?.success !== true) {
      throw new Error(`D1 query failed (${response.status}): ${data?.errors?.[0]?.message ?? ''}`)
    }
    return data.result[0].results
  }
}
