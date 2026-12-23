// The real Worker on a local workerd with an empty, migrated D1 and R2. Used by
// the integration tests and by `scripts/supabase-to-d1.mjs --env local`.
import { readdirSync, readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { Miniflare } from 'miniflare'

export async function startWorker(options = {}) {
  // Miniflare does not bundle npm dependencies; esbuild does what Wrangler
  // does at deploy time.
  const bundle = await build({
    entryPoints: [new URL('./worker.js', import.meta.url).pathname],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    conditions: ['workerd'],
    write: false,
    logLevel: 'silent',
  })
  const mf = new Miniflare({
    script: bundle.outputFiles[0].text,
    modules: true,
    compatibilityDate: '2025-01-01',
    d1Databases: ['DB'],
    r2Buckets: ['MEDIA'],
    bindings: {
      SESSION_SECRET: 'integration-secret',
      SUPABASE_URL: 'https://proj.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key',
    },
    ...options,
  })
  const db = await mf.getD1Database('DB')
  const migrationsDir = new URL('../migrations/', import.meta.url).pathname
  const sql = readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => readFileSync(`${migrationsDir}${name}`, 'utf8'))
    .join('\n--> statement-breakpoint\n')
  for (const statement of sql.split('--> statement-breakpoint')) {
    const trimmed = statement.trim()
    if (trimmed) {
      await db.prepare(trimmed).run()
    }
  }
  return { mf, db }
}
