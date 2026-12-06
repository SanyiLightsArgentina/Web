-- Behaviour of the price list, site metrics and their RLS. Run by scripts/sql-test/run.sh
-- after the stub and every migration in supabase/migrations.
\set ON_ERROR_STOP 1
\o /dev/null
\set admin '{"sub":"00000000-0000-4000-8000-000000000001","app_metadata":{"role":"admin"}}'
\set seller '{"sub":"00000000-0000-4000-8000-000000000002","app_metadata":{"role":"seller","username":"juan"}}'
\set other_seller '{"sub":"00000000-0000-4000-8000-000000000003","app_metadata":{"role":"seller","username":"ana"}}'

-- Setup, as the database owner. test_check raises, so ON_ERROR_STOP fails the run.
create function public.test_check(ok boolean, message text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL: %', message; end if;
end $$;

insert into public.categories (name) values ('Moving Head');
insert into public.products (model, description, category_id) values ('SPL-380', 'Beam 260', 1);
insert into public.price_list_items (sort, sector, family, name, model, price) values
  (1, 'Iluminación', 'Beam', 'Beam 260', '', 100),
  (2, 'Iluminación', 'Beam', 'Beam 260', 'B2', 200);
insert into public.price_list_links (label) values ('Cliente activo'), ('Cliente apagado');
update public.price_list_links set revoked_at = now() - interval '1 day' where label = 'Cliente apagado';
insert into public.price_list_links (label, expires_at) values ('Cliente vencido', now() - interval '1 hour');
select token as active from public.price_list_links where label = 'Cliente activo' \gset
select token as revoked from public.price_list_links where label = 'Cliente apagado' \gset
select token as expired from public.price_list_links where label = 'Cliente vencido' \gset
select id as admin_link from public.price_list_links where label = 'Cliente activo' \gset
-- psql does not expand :vars inside $$ blocks; those read the id from a setting.
select set_config('test.admin_link', :'admin_link', false);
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
select public.test_check(public.get_price_list(:'expired', 'v1') is null, 'an expired link must return null');
do $$ begin
  perform public.create_price_list_link('Intruso', 7);
  raise exception 'anon created a link';
exception when insufficient_privilege then null;
end $$;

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

-- Bots, headless browsers and scripts --------------------------------------------
select count(*) as before from public.site_events \gset
set role anon;
select set_config('request.headers', '{"user-agent":"Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"}', false);
select public.track_site_event('page_view', 'site', null, null, null, null, 'bot', null, 'home', 'direct');
select set_config('request.headers', '{"user-agent":"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36"}', false);
select public.track_site_event('page_view', 'site', null, null, null, null, 'bot', null, 'home', 'direct');
select public.test_check(public.get_price_list(:'active', 'bot') is not null, 'a headless browser still gets the price list');
select set_config('request.headers', '{"user-agent":"curl/8.5.0"}', false);
select public.track_site_event('page_view', 'site', null, null, null, null, 'bot', null, 'home', 'direct');
select set_config('request.headers', '{"accept":"*/*"}', false);
select public.track_site_event('page_view', 'site', null, null, null, null, 'bot', null, 'home', 'direct');
select set_config('request.headers', '{"user-agent":"Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"}', false);
select public.track_site_event('page_view', 'site', null, null, null, null, 'phone', null, 'home', 'direct');
select set_config('request.headers', '{"user-agent":"Mozilla/5.0 (Linux; Android 10; CUBOT_X30 Build/QP1A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"}', false);
select public.track_site_event('page_view', 'site', null, null, null, null, 'phone', null, 'home', 'direct');
select public.test_check(public.get_price_list(:'active', null) is not null, 'a browser the site does not count still gets the list');
select public.get_price_list(:'active', '');
reset role;
select public.test_check((select count(*) from public.site_events where kind = 'price_list_view' and session_id is null) = 1, 'an open from a browser without a visitor id still counts');
delete from public.site_events where kind = 'price_list_view' and session_id is null;
select set_config('request.headers', '', false);
select public.test_check((select count(*) from public.site_events where session_id = 'bot') = 0, 'bots, headless browsers, scripts and requests without a user agent record nothing');
select public.test_check((select count(*) from public.site_events) = :before + 2, 'phone browsers still record, and an open without a session does not');
delete from public.site_events where session_id = 'phone';

-- An admin -------------------------------------------------------------------
select set_config('request.jwt.claims', :'admin', false);
set role authenticated;

select count(*) as before from public.site_events \gset
select public.test_check(public.get_price_list(:'active', 'admin') is not null, 'an admin can open a link');
select public.track_site_event('page_view', 'site', null, null, null, null, 'admin', null, 'home', 'direct');
select public.test_check((select count(*) from public.site_events where session_id = 'admin' and kind = 'page_view') = 0, 'an admin browsing the site without a client link records nothing');
select public.track_site_event('price_item_view', 'price_list', null, (select min(id) from public.price_list_items), null, null, 'admin', :'active');
select public.test_check((select count(*) from public.site_events) = :before + 2
  and (select bool_and(from_panel) from public.site_events where session_id = 'admin'), 'an admin''s open and taps on a client link count for the link, marked as panel activity');
select public.test_check((select (report -> 'totals' ->> 'visitors')::int = (select count(distinct session_id) from public.site_events where not from_panel)
    and (report -> 'totals' ->> 'price_list_views')::int = (select count(*) from public.site_events where kind = 'price_list_view')
    and (report -> 'totals' ->> 'price_item_views')::int = (select count(*) from public.site_events where kind = 'price_item_view' and not from_panel)
    and (report -> 'top_price_items' -> 0 ->> 'views')::int >= 1
  from (select public.site_metrics(30) as report) r), 'site metrics leave panel activity out of visitors and the products-seen total, but keep it in link opens and the price-list ranking');

-- A new upload renumbers every item; views keep their labels.
select public.replace_price_list('[{"sector":"Iluminación","family":"Beam","name":"Beam 260","model":"","price":120,"price_per":"pack","pack_type":"Flight case","pack_qty":2,"pack_area":1.5}]'::jsonb, current_date, array['Iluminación']);
select public.test_check((select row(price_per, pack_type, pack_qty, pack_area)::text from public.price_list_items) = '(pack,"Flight case",2,1.50)', 'an upload stores price_per and the pack fields');
-- An upload takes every active link down, so no client keeps old prices; expired and revoked links keep their state.
select public.test_check(public.get_price_list(:'active', 'admin') is null, 'an upload revokes every active link');
select public.test_check((select revoked_at is null from public.price_list_links where token = :'expired'), 'an upload leaves expired links as they were');
select public.test_check((select revoked_at < now() - interval '1 second' from public.price_list_links where token = :'revoked'), 'an upload keeps the old revoked date');
do $$
begin
  perform public.set_price_list_link_revoked(
    (select id from public.price_list_links where label = 'Cliente activo'), false
  );
  raise exception 'A published link must not be reactivated';
exception when no_data_found then
  null;
end $$;
select public.test_check((select bool_and(invalidated) from public.price_list_links), 'all existing links are invalidated');
select public.create_price_list_link('Lista nueva') ->> 'token' as new_token \gset
select public.test_check(public.get_price_list(:'new_token', 'admin') -> 'items' -> 0 @> '{"price_per":"pack","pack_type":"Flight case","pack_qty":2,"pack_area":1.50}', 'the public read returns price_per and the pack fields');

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

-- tracking_since is the first recorded day, even when it falls outside the period.
insert into public.site_events (kind, source, page, created_at) values ('page_view', 'site', 'home', now() - interval '100 days');
select set_config('request.jwt.claims', :'admin', false);
set role authenticated;
select public.test_check(
  (public.site_metrics(30) ->> 'tracking_since')::date = ((now() - interval '100 days') at time zone 'America/Argentina/Buenos_Aires')::date,
  'tracking_since is the first recorded day, outside the period too'
);
reset role;
delete from public.site_events where created_at < now() - interval '99 days';

-- An admin creates links with or without an end date.
select set_config('request.jwt.claims', :'admin', false);
set role authenticated;
select public.test_check((public.create_price_list_link('Sin fin', null) ->> 'expires_at') is null, 'an admin can make a link that never expires');
select public.test_check((public.create_price_list_link('Por defecto') ->> 'expires_at')::timestamptz between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour', 'links last 7 days by default');
reset role;

-- A seller ---------------------------------------------------------------------
select set_config('request.jwt.claims', :'seller', false);
set role authenticated;

select public.create_price_list_link('  Cliente de Juan  ', 15) as seller_link_json \gset
select (:'seller_link_json'::jsonb ->> 'token') as seller_token, (:'seller_link_json'::jsonb ->> 'id') as seller_link \gset
select set_config('test.seller_link', :'seller_link', false);
select public.test_check(:'seller_link_json'::jsonb ->> 'label' = 'Cliente de Juan', 'the label is trimmed');
select public.test_check(:'seller_link_json'::jsonb ->> 'seller' = 'juan', 'the link records the seller');
select public.test_check((:'seller_link_json'::jsonb ->> 'expires_at')::timestamptz > now() + interval '14 days', 'a seller picks the duration');

do $$ begin
  perform public.create_price_list_link('Para siempre', null);
  raise exception 'a seller made a link that never expires';
exception when invalid_parameter_value then null;
end $$;
do $$ begin
  perform public.create_price_list_link('Un año', 365);
  raise exception 'a seller made a link longer than 90 days';
exception when invalid_parameter_value then null;
end $$;
do $$ begin
  insert into public.price_list_links (label) values ('Directo');
  raise exception 'a seller inserted a link directly';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform public.site_metrics(30);
  raise exception 'a seller read the site report';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform public.replace_price_list('[]'::jsonb, current_date, array[]::text[]);
  raise exception 'a seller replaced the price list';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform public.set_price_list_link_revoked(current_setting('test.admin_link')::uuid, true);
  raise exception 'a seller switched off an admin link';
exception when no_data_found then null;
end $$;

select public.test_check((select count(*) from public.price_list_items) = 0, 'a seller cannot read prices directly');
select public.test_check((select count(*) from public.price_list_links) = 1, 'a seller only sees their own links');
update public.price_list_links set label = 'Cambiado';
delete from public.price_list_links;
select public.test_check((select count(*) from public.price_list_links where label = 'Cliente de Juan') = 1, 'a seller cannot edit or delete links directly');

select public.test_check(public.get_price_list(:'seller_token', 'juan') is not null, 'a seller can open their link');
reset role;
select public.test_check((select count(*) from public.site_events where session_id = 'juan') = 1
  and (select bool_and(from_panel) from public.site_events where session_id = 'juan'), 'a seller opening their own link counts for it, marked as panel activity');

-- A client opens the seller's link.
select min(id) as item_now from public.price_list_items \gset
select set_config('request.jwt.claims', '', false);
select min(id) as demo_product from public.products \gset
set role anon;
select public.get_price_list(:'seller_token', 'c1') is not null;
select public.track_site_event('price_item_view', 'price_list', null, :item_now, null, null, 'c1', :'seller_token');
select public.track_site_event('search', 'site', null, null, 'beam', 0, 'c1', :'seller_token');
reset role;

select set_config('request.jwt.claims', :'seller', false);
set role authenticated;
select public.track_site_event('product_view', 'site', :demo_product, null, null, null, 'juan', :'seller_token');
select public.track_site_event('product_view', 'site', :demo_product, null, null, null, 'juan', :'seller_token');
select public.track_site_event('search', 'site', null, null, 'panel', 0, 'juan', :'seller_token');
select public.track_site_event('search', 'site', null, null, 'panel', 0, 'juan', :'seller_token');

do $$
declare
  report jsonb := public.price_list_link_metrics(30);
begin
  assert jsonb_array_length(report) = 1, 'a seller only gets numbers for their own links';
  assert (report -> 0 ->> 'opens')::int = 2 and (report -> 0 ->> 'item_views')::int = 1, 'the seller sees their client''s visit and their own';
  assert report -> 0 ->> 'link_id' = current_setting('test.seller_link'), 'the report belongs to the seller';
  assert report -> 0 -> 'top_items' = '[
    {"label":"SPL-380","source":"web","views":2}, {"label":"Beam 260","source":"lista","views":1}
  ]'::jsonb, 'the link ranks web and price-list items together and includes panel views';
  assert report -> 0 -> 'searches' = '[
    {"query":"panel","count":2}, {"query":"beam","count":1}
  ]'::jsonb, 'the link ranks both panel and client searches';
end $$;
select public.price_list_link_metrics(30) -> 0 as seller_metrics \gset
select public.set_price_list_link_revoked(:'seller_link', true);
select public.test_check(public.get_price_list(:'seller_token', 'juan') is null, 'a seller can switch off their own link');
reset role;

select set_config('request.jwt.claims', :'other_seller', false);
set role authenticated;
select public.test_check((select count(*) from public.price_list_links) = 0, 'another seller sees none of them');
select public.test_check(jsonb_array_length(public.price_list_link_metrics(30)) = 0, 'another seller gets no numbers');
do $$ begin
  perform public.set_price_list_link_revoked(current_setting('test.seller_link')::uuid, false);
  raise exception 'another seller switched a link back on';
exception when no_data_found then null;
end $$;
reset role;

select set_config('request.jwt.claims', :'admin', false);
set role authenticated;
select public.site_metrics(30) as site_report \gset
select public.test_check(
  jsonb_array_length(:'site_report'::jsonb -> 'links') = 3,
  'the admin report keeps every link, including the one only the admin opened'
);
select public.test_check(
  (select link from jsonb_array_elements(:'site_report'::jsonb -> 'links') link where link ->> 'link_id' = :'seller_link')
    = :'seller_metrics'::jsonb,
  'admins and sellers see the same per-link report'
);
select public.test_check(
  :'site_report'::jsonb -> 'totals' -> 'product_views' = '0'::jsonb
    and :'site_report'::jsonb -> 'top_products' = '[]'::jsonb
    and :'site_report'::jsonb -> 'top_categories' = '[]'::jsonb
    and :'site_report'::jsonb -> 'totals' -> 'searches' = '1'::jsonb
    and :'site_report'::jsonb -> 'top_searches' = '[{"query":"beam","count":1,"results":0}]'::jsonb
    and :'site_report'::jsonb -> 'empty_searches' = '[{"query":"beam","count":1}]'::jsonb,
  'the site report excludes panel product views and panel searches'
);
select public.set_price_list_link_revoked(:'seller_link', false);
select public.test_check(public.get_price_list(:'seller_token', 'admin') is not null, 'an admin can switch a seller link back on');
reset role;

\echo 'price-list-and-metrics: all checks passed'
