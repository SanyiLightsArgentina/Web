# Production Supabase

The site runs on the Supabase project `sanyi` (ref `yxldaywdnpzpfeftctpr`). Its URL and anon key ship in every page, so they are not secrets; the service-role key is.

## Esquema

El repositorio es la fuente de verdad. `supabase/migrations/` tiene una migración por cambio, en orden. La primera (`20261204120000_baseline.sql`) es el esquema que producción ya tenía cuando se adoptó el flujo; las siguientes son cambios nuevos.

```sh
supabase migration new <nombre>   # crea supabase/migrations/<timestamp>_<nombre>.sql
bun run test:sql                  # stub + todas las migraciones + scripts/sql-test/*.test.sql
```

- Al mergear en `main`, la integración de Supabase con GitHub aplica las migraciones pendientes a producción ([Deploy de migraciones](#deploy-de-migraciones-github)). No hay ningún paso manual.
- `supabase migration repair --status reverted|applied <version>` solo se usó una vez, para alinear el historial de producción con el baseline. No hace falta para los cambios nuevos.

Nunca correr DDL a mano (dashboard, `db query`, `db push` local). Si producción y el repo se separan, el arreglo es una migración nueva que la corrija.

## Access

The `supabase` CLI on the maintainer's machine is already logged in and lists this project (`supabase projects list`). Use it before asking anyone for credentials.

- **Consultas de solo lectura**: `scripts/prod-query.sh "select count(*) from public.price_list_items"`. It links once into a cache folder outside the repo (linking writes a `supabase/` folder) and reuses it on later calls.

- **Keys**: `supabase projects api-keys --project-ref yxldaywdnpzpfeftctpr -o json` gives `anon` and `service_role`. Keep the service-role key in a temp file and delete it when done.
- **Storage**: the REST API with the service-role key (`POST /storage/v1/object/<bucket>/<path>`). Buckets: `product-images` (catalog, client logos, and `price-list/` photos), `product-content`, `product-videos`.

## Deploy de migraciones (GitHub)

El deploy lo hace la integración oficial de Supabase: Dashboard → Project Settings → Integrations → GitHub.

| Campo                  | Valor                      |
| ---------------------- | -------------------------- |
| Repository             | `SanyiLightsArgentina/Web` |
| Working directory      | `.`                        |
| Deploy to production   | encendido                  |
| Production branch name | `main`                     |
| Automatic branching    | apagado (es del plan Pro)  |

Al mergear en `main` aplica las migraciones nuevas y, si están declaradas en `supabase/config.toml`, las Edge Functions y los buckets. No la reemplaces por un workflow: un `db push` en paralelo competiría por las mismas migraciones.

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

## Antes de mergear un cambio de esquema

- `bun run test:sql` aplica todas las migraciones sobre un Postgres limpio y corre los tests: es la prueba real del SQL.
- Prove a change from outside with the anon key (for example, a private table answers `42501`).
- Clean up any test rows you create, and say what you touched.

## Limits

The Free plan allows 500 MB of database, 1 GB of Storage and 5 GB of egress a month, and has no automatic backups. On 2026-12-23 the database was 18 MB and Storage 136 MB, with public media already served from Cloudflare R2.
