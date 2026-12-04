-- The slice of a Supabase database that scripts/*.sql relies on, for a plain Postgres.
-- auth.uid() and auth.jwt() read the request claims the way Supabase does, so a test
-- picks who is calling with set_config('request.jwt.claims', ...) and SET ROLE.
create role anon nologin;
create role authenticated nologin;
grant usage on schema public to anon, authenticated;

create schema extensions;
create extension pgcrypto schema extensions;
grant usage on schema extensions to anon, authenticated;

create schema auth;
grant usage on schema auth to anon, authenticated;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;

-- The catalog tables the metrics join against.
create table public.categories (id bigint generated always as identity primary key, name text not null);
create table public.products (id bigint generated always as identity primary key, model text not null, category_id bigint references public.categories (id));
grant select on public.categories, public.products to anon, authenticated;
