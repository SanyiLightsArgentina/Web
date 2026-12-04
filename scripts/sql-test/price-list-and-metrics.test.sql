-- Behaviour of scripts/price-list-and-metrics.sql. Run by scripts/sql-test/run.sh after
-- the stub and the migration (applied twice, so it must be idempotent).
\set ON_ERROR_STOP 1
\o /dev/null
\set admin '{"sub":"00000000-0000-4000-8000-000000000001","app_metadata":{"role":"admin"}}'

-- Setup, as the database owner. test_check raises, so ON_ERROR_STOP fails the run.
create function public.test_check(ok boolean, message text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL: %', message; end if;
end $$;

-- Old text rows (price-list-and-metrics.before.sql) were moved into the fields.
do $$ begin
  assert not exists (select 1 from information_schema.columns where table_name = 'price_list_items' and column_name in ('unit', 'pack')), 'unit and pack are dropped';
  assert (select array_agg(row(price_per, pack_type, pack_qty, pack_area)::text order by model) from public.price_list_items where sector = 'Legacy')
    = array['("","",,)', '(pack,"Flight case",2,)', '(unit,Caja,4,)', '(pack,"Flight case",8,2.00)', '(kit,"",,)', '("","Flight case",1,)'],
    'old unit and pack text become price_per and pack fields';
end $$;
delete from public.price_list_items where sector = 'Legacy';
insert into public.categories (name) values ('Moving Head');
insert into public.products (model, category_id) values ('SPL-380', 1);
insert into public.price_list_items (sort, sector, family, name, model, price) values
  (1, 'Iluminación', 'Beam', 'Beam 260', '', 100),
  (2, 'Iluminación', 'Beam', 'Beam 260', 'B2', 200);
insert into public.price_list_links (label) values ('Cliente activo'), ('Cliente apagado');
update public.price_list_links set revoked_at = now() where label = 'Cliente apagado';
select token as active from public.price_list_links where label = 'Cliente activo' \gset
select token as revoked from public.price_list_links where label = 'Cliente apagado' \gset
select id as item1 from public.price_list_items where model = '' \gset

-- A visitor ------------------------------------------------------------------
set role anon;

do $$ begin
  perform 1 from public.price_list_items;
  raise exception 'anon read price_list_items';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform 1 from public.price_list_links;
  raise exception 'anon read price_list_links';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform public.site_metrics(30);
  raise exception 'anon read site_metrics';
exception when insufficient_privilege then null;
end $$;

select public.test_check((public.get_price_list(:'active', 'v1') -> 'items') is not null, 'an active link must return the list');
select public.test_check(public.get_price_list(:'revoked', 'v1') is null, 'a revoked link must return null');
select public.test_check(public.get_price_list('unknown-token', 'v1') is null, 'an unknown token must return null');

select public.track_site_event('page_view', 'site', null, null, null, null, 'v1', null, 'home', 'google');
select public.track_site_event('page_view', 'site', null, null, null, null, 'v1', null, 'evil', 'direct');
select public.track_site_event('page_view', 'site', null, null, null, null, 'v1', null, 'catalog', 'evil');
select public.track_site_event('price_item_view', 'price_list', null, :item1, null, null, 'v1', :'active');
select public.track_site_event('price_item_view', 'price_list', null, :item1 + 1, null, null, 'v1', :'active');
select public.track_site_event('price_item_view', 'price_list', null, :item1, null, null, 'v1', :'revoked');
reset role;

do $$ begin
  assert (select count(*) from public.site_events where kind = 'page_view') = 2, 'an invalid page is dropped, a valid one kept';
  assert (select channel from public.site_events where kind = 'page_view' and page = 'catalog') is null, 'an invalid channel is stored as null';
  assert (select count(*) from public.site_events where kind = 'price_list_view') = 1, 'only the active link counts as opened';
  assert (select count(*) from public.site_events where kind = 'price_item_view') = 2, 'item views from a revoked link are dropped';
end $$;

-- An admin -------------------------------------------------------------------
select set_config('request.jwt.claims', :'admin', false);
set role authenticated;

select count(*) as before from public.site_events \gset
select public.test_check(public.get_price_list(:'active', 'admin') is not null, 'an admin can open a link');
select public.track_site_event('page_view', 'site', null, null, null, null, 'admin', null, 'home', 'direct');
select public.test_check((select count(*) from public.site_events) = :before, 'admin sessions must not record events');

-- A new upload renumbers every item; views keep their labels.
select public.replace_price_list('[{"sector":"Iluminación","family":"Beam","name":"Beam 260","model":"","price":120,"price_per":"pack","pack_type":"Flight case","pack_qty":2,"pack_area":1.5}]'::jsonb, current_date, array['Iluminación']);
select public.test_check((select row(price_per, pack_type, pack_qty, pack_area)::text from public.price_list_items) = '(pack,"Flight case",2,1.50)', 'an upload stores price_per and the pack fields');
select public.test_check(public.get_price_list(:'active', 'admin') -> 'items' -> 0 @> '{"price_per":"pack","pack_type":"Flight case","pack_qty":2,"pack_area":1.50}', 'the public read returns price_per and the pack fields');

do $$
declare
  report jsonb := public.site_metrics(30);
begin
  assert (report -> 'totals' ->> 'page_views')::int = 2, 'the two valid page views';
  assert (select sum((day ->> 'views')::int) from jsonb_array_elements(report -> 'daily') day) = (report -> 'totals' ->> 'page_views')::int,
    'daily views equal the page-view total (a price-list open is not counted twice)';
  assert (select count(*) from jsonb_array_elements(report -> 'top_price_items')) = 2, 'items sharing a name but not a model stay apart';
  assert report -> 'top_price_items' @> '[{"label":"Beam 260"},{"label":"Beam 260 · B2"}]', 'item views survive an upload that renumbers items';
end $$;
reset role;

\echo 'price-list-and-metrics: all checks passed'
