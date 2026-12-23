# Cloudflare Worker

| Environment | Worker              | R2 bucket             | D1 database        |
| ----------- | ------------------- | --------------------- | ------------------ |
| Staging     | `sanyi-api-staging` | `sanyi-media-staging` | `sanyi-db-staging` |
| Production  | `sanyi-api`         | `sanyi-media`         | `sanyi-db`         |

Enable R2 and register the account's `workers.dev` subdomain in Cloudflare. R2 buckets stay private and the Worker serves public reads under `/media/<key>`. Keep object keys immutable. D1 holds the nine application tables (`apps/api/migrations/`, generated from `src/schema.js` with Drizzle); production data reaches it at the #105 cutover, not before.

Install dependencies with `bun install` from the repo root. Sign in to Wrangler and run these commands from `apps/api`. The D1 IDs pin each deployment to its existing database.

```sh
npx --yes wrangler@4.171.1 deploy --env staging
npx --yes wrangler@4.171.1 deploy --env production
```

For each environment, use the URL emitted by Wrangler. Check `GET /health` for `200` and `{"ok":true}`. Upload a small object to the matching bucket under a unique key and check `GET /media/<key>` with and without `Range: bytes=0-1`. Expect `206` with `Content-Range` for the range and `200` for the full file. Both responses should advertise immutable caching and include `Access-Control-Allow-Origin` when the request passes `Origin: https://sanyilights.com.ar` or an allowed SanyiLights Vercel preview origin.

## Media writes (#102)

The panel uploads and retires media against `PUT`/`DELETE /media/<bucket>/<path>` on this Worker (same namespaces the panel manages in Supabase Storage: `products/`, `site/`, `clients/`, `price-list/`). Object keys in R2 are `<bucket>/<path>` in the single environment bucket. During the transition the Worker authorizes writes with the caller's Supabase access token: it resolves the token against Supabase Auth (`SUPABASE_URL` is pinned in `wrangler.jsonc`) and requires an admin panel user. Set the public anon key as a Worker secret per environment before deploying writes:

```sh
npx --yes wrangler@4.171.1 secret put SUPABASE_ANON_KEY --env staging
npx --yes wrangler@4.171.1 secret put SUPABASE_ANON_KEY --env production
```

The frontend opts in per deployment with `VITE_MEDIA_ORIGIN=<worker origin>` (a build-time variable, so flipping media means redeploying the frontend). With it set, `createR2MediaStore` writes to R2 while the rest of the app stays on Supabase; without it, media keeps using Supabase Storage.

## One-time Storage migration (#102)

Run from the repo root with `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` set (plus the Supabase keys in `.env.local`):

```sh
node scripts/media-to-r2.mjs --env staging --dry-run   # plan only, no Cloudflare calls
node scripts/media-to-r2.mjs --env staging             # copy into sanyi-media-staging
node scripts/media-to-r2.mjs --env staging --verify    # counts and byte sizes must match
node scripts/media-to-r2.mjs --env production          # copy into sanyi-media
node scripts/media-to-r2.mjs --env production --verify
VITE_MEDIA_ORIGIN=<worker origin> node scripts/media-url-backfill.mjs --dry-run
VITE_MEDIA_ORIGIN=<worker origin> SUPABASE_SERVICE_ROLE_KEY=... node scripts/media-url-backfill.mjs --apply
```

Then deploy the frontend with `VITE_MEDIA_ORIGIN` set and verify storefront media plus `/admin` uploads. Keep the Supabase objects untouched for at least 7 days: rollback is removing `VITE_MEDIA_ORIGIN`, redeploying, and running the backfill with `--reverse --apply` — no object moves needed.

## D1 API and panel auth (#103)

`src/api.js` serves every `Backend` contract over D1 (`src/schema.js` via Drizzle): public catalog and site-settings reads, admin catalog/site-section/price-list writes, panel link management with seller ownership and the 30-links/day limit, anonymous tracking and web-vitals rollups, admin metrics, seller account management, and `POST /auth/login` returning a signed session token that the panel sends as `Authorization: Bearer` (PBKDF2-SHA256 password hashes in the `users` table). It is not a cookie because `workers.dev` is another site than the storefront and Safari drops third-party cookies. The authorization rules mirror the Supabase RLS/RPC rules in `supabase/migrations/`; `src/*.integration.mjs` prove each boundary, and the frontend adapter, against the real Worker on a local D1 through Miniflare (`bun run test:api`).

Schema changes go through Drizzle like Supabase migrations go through `supabase migration new`: edit `src/schema.js`, run `bunx drizzle-kit generate` from `apps/api`, commit the generated SQL, and apply with Wrangler per environment:

```sh
npx --yes wrangler@4.171.1 secret put SESSION_SECRET --env staging
npx --yes wrangler@4.171.1 secret put SESSION_SECRET --env production
npx --yes wrangler@4.171.1 d1 migrations apply sanyi-db-staging --env staging
npx --yes wrangler@4.171.1 d1 migrations apply sanyi-db --env production
```

Without `SESSION_SECRET` the auth endpoints fail closed (503).

Workers Free allows 10 ms of CPU per request. Heavy counting belongs in SQL (`src/metrics-sql.js`), because D1 query time is not Worker CPU.

## Cutover from Supabase (#104, #105)

The frontend picks its backend at build time: `VITE_BACKEND=cloudflare` with `VITE_MEDIA_ORIGIN=<worker origin>`, or Supabase without `VITE_BACKEND`. Run everything on staging first (`--env staging`, a Vercel preview with the staging origin), then on production:

1. Apply the D1 migrations, set `SESSION_SECRET` (`openssl rand -base64 32`) and deploy the Worker with the commands above.
2. Ask panel users to stop editing. From the repo root, with `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CLOUDFLARE_API_TOKEN` (D1 edit) and `CLOUDFLARE_ACCOUNT_ID` set:

   ```sh
   node scripts/supabase-to-d1.mjs --env production --dry-run
   node scripts/supabase-to-d1.mjs --env production --passwords-out <file outside the repo>
   ```

   It copies the nine tables, compares every row, and exits 1 on any drift. Supabase Auth hashes cannot be reused, so each account gets a new password in that file (mode 600): send them privately and delete it. A rerun refreshes the data and keeps the passwords. It refuses a D1 that already recorded visits.

3. Set `VITE_BACKEND=cloudflare` for Production in Vercel and redeploy. Check `/`, a `/lista/:token`, `/admin` and `/vendedores`, and the Worker's error rate.
4. **Rollback:** remove `VITE_BACKEND` and redeploy. Supabase still has the data as of step 2, so edits, links and visits made on Cloudflare since then do not come back with it.

`node scripts/d1-panel-user.mjs --env production create|reset|disable|enable|list` manages accounts in D1, including admins.
