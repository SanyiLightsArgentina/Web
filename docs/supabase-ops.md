# Production Supabase

The site runs on the Supabase project `sanyi` (ref `yxldaywdnpzpfeftctpr`). Its URL and anon key ship in every page, so they are not secrets; the service-role key is.

## Access

The `supabase` CLI on the maintainer's machine is already logged in and lists this project (`supabase projects list`). Use it before asking anyone for credentials.

- **SQL**: link from a scratch folder, never the repo (linking writes a `supabase/` folder), then run a file or a query:

  ```sh
  cd "$(mktemp -d)" && supabase link --project-ref yxldaywdnpzpfeftctpr
  supabase db query --linked -f /path/to/scripts/<migration>.sql
  supabase db query --linked "select count(*) from public.price_list_items"
  ```

- **Keys**: `supabase projects api-keys --project-ref yxldaywdnpzpfeftctpr -o json` gives `anon` and `service_role`. Keep the service-role key in a temp file and delete it when done.
- **Storage**: the REST API with the service-role key (`POST /storage/v1/object/<bucket>/<path>`). Buckets: `product-images` (catalog, client logos, and `price-list/` photos), `product-content`, `product-videos`.

## Before changing production

- Run `npm run test:sql` on the migration first; migrations under `scripts/` are run by hand and must be idempotent.
- Prove a change from outside with the anon key (for example, a private table answers `42501`).
- Clean up any test rows you create, and say what you touched.

## Limits

The project is on the free tier: no automatic backups, and Storage is the tight limit.
