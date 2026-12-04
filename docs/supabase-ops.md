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

## Cuentas del panel

Sellers are managed from the panel (Vendedores), through the `panel-users` Edge Function. Deploy it from the repo root after changing it; Supabase gives it `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` on its own:

```sh
supabase functions deploy panel-users --project-ref yxldaywdnpzpfeftctpr
```

Admins and sellers sign in with `<username>@panel.sanyilights.invalid`. `scripts/panel-user.mjs` creates and manages them with the service-role key:

```sh
export SUPABASE_SERVICE_ROLE_KEY="$(cat /tmp/key)"   # from `supabase projects api-keys`
node scripts/panel-user.mjs create juan seller        # prints a random password once
node scripts/panel-user.mjs reset juan                # new password
node scripts/panel-user.mjs disable juan              # blocks sign-in; their links keep working until they expire
node scripts/panel-user.mjs list
```

A disabled seller's links stay active until they expire; switch them off from Lista de precios if needed.

## Before changing production

- Run `npm run test:sql` on the migration first; migrations under `scripts/` are run by hand and must be idempotent.
- Prove a change from outside with the anon key (for example, a private table answers `42501`).
- Clean up any test rows you create, and say what you touched.

## Limits

The project is on the free tier: no automatic backups, and Storage is the tight limit.
