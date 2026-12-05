-- The slice of a Supabase database that supabase/migrations/*.sql relies on, for a plain Postgres.
-- auth.uid() and auth.jwt() read the request claims the way Supabase does, so a test
-- picks who is calling with set_config('request.jwt.claims', ...) and SET ROLE.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;

create schema extensions;
create extension pgcrypto schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;

create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;
