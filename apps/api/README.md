# Cloudflare Worker

| Environment | Worker              | R2 bucket             | D1 database        |
| ----------- | ------------------- | --------------------- | ------------------ |
| Staging     | `sanyi-api-staging` | `sanyi-media-staging` | `sanyi-db-staging` |
| Production  | `sanyi-api`         | `sanyi-media`         | `sanyi-db`         |

Enable R2 and register the account's `workers.dev` subdomain in Cloudflare. R2 buckets stay private and the Worker serves public reads under `/media/<key>`. Keep object keys immutable. D1 is bound for future migrations under `apps/api/migrations/`. This setup starts with an empty database.

Run these commands from `apps/api`. The D1 IDs pin each deployment to its existing database. For GitHub Actions, set repository secrets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` with an account-scoped token that can edit Workers Scripts, D1, and Workers R2 Storage. Run **Deploy Cloudflare Worker** manually for the selected environment.

```sh
npx --yes wrangler@4.171.1 deploy --env staging
npx --yes wrangler@4.171.1 deploy --env production
```

For each environment, use the URL emitted by Wrangler. Check `GET /health` for `200` and `{"ok":true}`. Upload a small object to the matching bucket under a unique key and check `GET /media/<key>` with and without `Range: bytes=0-1`. Expect `206` with `Content-Range` for the range and `200` for the full file. Both responses should advertise immutable caching and include `Access-Control-Allow-Origin` when the request passes `Origin: https://sanyilights.com.ar` or an allowed SanyiLights Vercel preview origin.
