-- Behaviour of the clients_visible Site section key (supabase/migrations/*_clients_visible.sql).
-- Run by scripts/sql-test/run.sh after the stub and every migration.
\set ON_ERROR_STOP 1
\o /dev/null
\set admin '{"sub":"00000000-0000-4000-8000-000000000001","app_metadata":{"role":"admin"}}'
\set seller '{"sub":"00000000-0000-4000-8000-000000000002","app_metadata":{"role":"seller","username":"juan"}}'

set role authenticated;
select set_config('request.jwt.claims', :'admin', false);

select public.save_site_section('clients_visible', 'true'::jsonb);
do $$ begin
  assert (select value from public.site_settings where key = 'clients_visible') = 'true'::jsonb, 'an admin can show the clients section';
end $$;
select public.save_site_section('clients_visible', 'false'::jsonb);
do $$ begin
  assert (select value from public.site_settings where key = 'clients_visible') = 'false'::jsonb, 'an admin can hide it again';
end $$;

do $$ begin
  perform public.save_site_section('clients_visible', '"yes"'::jsonb);
  raise exception 'a non-boolean clients_visible was saved';
exception when raise_exception then
  if sqlerrm <> 'Expected boolean' then raise; end if;
end $$;

-- The other sections still save.
select public.save_site_section('clients', '[{"id":"c1","company":"Co","logo":"","link":""}]'::jsonb);

select set_config('request.jwt.claims', :'seller', false);
do $$ begin
  perform public.save_site_section('clients_visible', 'true'::jsonb);
  raise exception 'a seller changed clients_visible';
exception when insufficient_privilege then null;
end $$;
reset role;

\o
\echo 'add-clients-visible: all checks passed'
