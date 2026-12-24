# Cloudflare Worker

| Environment | Worker              | R2 bucket             | D1 database        |
| ----------- | ------------------- | --------------------- | ------------------ |
| Staging     | `sanyi-api-staging` | `sanyi-media-staging` | `sanyi-db-staging` |
| Production  | `sanyi-api`         | `sanyi-media`         | `sanyi-db`         |

Enable R2 and register the account's `workers.dev` subdomain in Cloudflare. R2 buckets stay private and the Worker serves public reads under `/media/<key>`. Keep object keys immutable. D1 holds the nine application tables (`apps/api/migrations/`, generated from `src/schema.js` with Drizzle).

Validation rules and payload types come from `packages/core` (`@sanyi/core/*`), the same code the panel runs. It is TypeScript that Node loads directly, so it only uses erasable syntax.

Install dependencies with `bun install` from the repo root. Sign in to Wrangler and run these commands from `apps/api`. The D1 IDs pin each deployment to its existing database.

```sh
npx --yes wrangler@4.171.1 deploy --env staging
npx --yes wrangler@4.171.1 deploy --env production
```

Cloudflare Workers Builds deploys production on every merge to `main` (the "Workers Builds: sanyi-api" check on the commit); staging is only deployed by hand. For each environment, use the URL emitted by Wrangler. Check `GET /health` for `200` and `{"ok":true}`. Upload a small object to the matching bucket under a unique key and check `GET /media/<key>` with and without `Range: bytes=0-1`. Expect `206` with `Content-Range` for the range and `200` for the full file. Both responses should advertise immutable caching and include `Access-Control-Allow-Origin` when the request passes `Origin: https://sanyilights.com.ar` or an allowed SanyiLights Vercel preview origin.

The frontend reads the Worker's origin from `VITE_MEDIA_ORIGIN` at build time. Vercel sets it to the production Worker for Production and to the staging Worker for previews.

## Media writes (#102)

The panel uploads and retires media against `PUT`/`DELETE /media/<bucket>/<path>`, only in the namespaces it manages (`products/`, `site/`, `clients/`, `price-list/`) and only with an admin session. Object keys in R2 are `<bucket>/<path>` in the single environment bucket.

## D1 API and panel auth (#103)

`src/api.js` serves every `Backend` contract over D1 (`src/schema.js` via Drizzle): public catalog and site-settings reads, admin catalog/site-section/price-list writes, panel link management with seller ownership and the 30-links/day limit, anonymous tracking and web-vitals rollups, admin metrics, seller account management, and `POST /auth/login` returning a signed session token that the panel sends as `Authorization: Bearer` (PBKDF2-SHA256 password hashes in the `users` table). It is not a cookie because `workers.dev` is another site than the storefront and Safari drops third-party cookies. `src/*.integration.mjs` prove each authorization boundary, and the frontend adapter, against the real Worker on a local D1 through Miniflare (`bun run test:api`).

For a schema change, edit `src/schema.js`, run `bunx drizzle-kit generate` from `apps/api`, commit the generated SQL, and apply with Wrangler per environment:

```sh
npx --yes wrangler@4.171.1 d1 migrations apply sanyi-db-staging --env staging
npx --yes wrangler@4.171.1 d1 migrations apply sanyi-db --env production
```

Apply a migration before deploying the code that needs it. Each environment has a `SESSION_SECRET` (`wrangler secret put SESSION_SECRET --env <env>`, from `openssl rand -base64 32`): without it the auth endpoints fail closed (503), and changing it signs everyone out.

Workers Free allows 10 ms of CPU per request. Heavy counting belongs in SQL (`src/metrics-sql.js`), because D1 query time is not Worker CPU.

## Panel accounts

Admins manage sellers in the panel. Admin accounts are managed from the repo root, with `CLOUDFLARE_API_TOKEN` (D1 edit) and `CLOUDFLARE_ACCOUNT_ID` set:

```sh
node scripts/d1-panel-user.mjs --env production create <username> admin
node scripts/d1-panel-user.mjs --env production reset|disable|enable <username>
node scripts/d1-panel-user.mjs --env production list
```

`create` and `reset` print a random password once: send it privately.

## Backups

D1 Time Travel restores any minute of the last 7 days on Workers Free. For a longer-lived copy, export outside the repo: it contains prices and password hashes.

```sh
npx --yes wrangler@4.171.1 d1 time-travel info sanyi-db --env production
npx --yes wrangler@4.171.1 d1 export sanyi-db --remote --env production --output <file outside the repo>
```
