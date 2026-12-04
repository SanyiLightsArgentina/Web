-- Private price list and site metrics. Safe to re-run.
--
-- Prices and price-list links are admin-only tables. Clients never read them
-- directly: /lista/<token> calls get_price_list, which returns prices only for
-- an active link. Site metrics are written through track_site_event (validated,
-- capped) and read by admins through site_metrics.
--
-- Sellers (app_metadata.role = 'seller') only see the links they created. They
-- create and switch them off through create_price_list_link and
-- set_price_list_link_revoked, and read their own numbers through
-- price_list_link_metrics. Every other table stays admin-only.
begin;

-- Price list ---------------------------------------------------------------
-- Its own list, not the site catalog: it carries packs, units and items the
-- site does not show. Prices never go to the repository (it is public).
create table if not exists public.price_list_items (
  id bigint generated always as identity primary key,
  sort integer not null default 0,
  sector text not null check (length(btrim(sector)) between 1 and 60),
  family text not null check (length(btrim(family)) between 1 and 60),
  name text not null check (length(btrim(name)) between 1 and 160),
  model text not null default '' check (length(model) <= 80),
  price numeric(12,2) check (price is null or price >= 0),
  is_new boolean not null default false,
  image text not null default '' check (image = '' or image ~ '^(https://|/)'),
  updated_at timestamptz not null default now()
);
-- Pack and "price per" as fields, so the list can be filtered and counted by them.
-- price_per '' leaves it unsaid; 'pack' prices the whole pack (pack_type, pack_qty).
alter table public.price_list_items add column if not exists price_per text not null default ''
  check (price_per in ('', 'unit', 'pack', 'kit'));
alter table public.price_list_items add column if not exists pack_type text not null default ''
  check (length(pack_type) <= 40);
alter table public.price_list_items add column if not exists pack_qty integer
  check (pack_qty is null or pack_qty between 1 and 100000);
alter table public.price_list_items add column if not exists pack_area numeric(8,2)
  check (pack_area is null or pack_area > 0);

-- Lists saved before those fields kept them as text: unit "por flight case de 2 u."
-- and pack "Flight case · 2 u. · 2 m²". Move them over, refusing any text that does
-- not fit rather than dropping it.
do $$
declare v_bad text;
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public'
    and table_name = 'price_list_items' and column_name = 'pack') then
    return;
  end if;
  execute $q$
    select string_agg(id || ': ' || unit || ' / ' || pack, '; ')
    from public.price_list_items
    where not (btrim(unit) ~* '^(|por unidad|por kit|por .+ de \d+ u\.?)$')
       or not (btrim(pack) ~ '^([^·0-9]+?)?( ?· ?)?(\d+ u\.)?( · \d+([.,]\d+)? m²)?$')
  $q$ into v_bad;
  if v_bad is not null then
    raise exception 'Unreadable unit or pack text: %', v_bad;
  end if;
  execute $q$
    update public.price_list_items set
      price_per = case
        when btrim(unit) = '' then ''
        when btrim(unit) ~* '^por unidad$' then 'unit'
        when btrim(unit) ~* '^por kit$' then 'kit'
        else 'pack' end,
      pack_type = coalesce(btrim(substring(pack from '^([^·0-9]+)')), ''),
      pack_qty = substring(pack from '(\d+) u\.')::integer,
      pack_area = replace(substring(pack from '(\d+(?:[.,]\d+)?) m²'), ',', '.')::numeric
  $q$;
  alter table public.price_list_items drop column unit, drop column pack;
end;
$$;
alter table public.price_list_items enable row level security;
revoke all on public.price_list_items from anon, authenticated;
grant select, insert, update, delete on public.price_list_items to authenticated;
drop policy if exists "Admin price items" on public.price_list_items;
create policy "Admin price items" on public.price_list_items for all to authenticated
using (((select auth.uid()) is not null and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'))
with check (((select auth.uid()) is not null and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'));

-- One row: the date printed as "actualizado al" and the order of sectors.
create table if not exists public.price_list_settings (
  id integer primary key default 1 check (id = 1),
  updated_on date not null default current_date,
  sectors text[] not null default '{}'
);
insert into public.price_list_settings (id) values (1) on conflict (id) do nothing;
alter table public.price_list_settings enable row level security;
revoke all on public.price_list_settings from anon, authenticated;
grant select, insert, update on public.price_list_settings to authenticated;
drop policy if exists "Admin price settings" on public.price_list_settings;
create policy "Admin price settings" on public.price_list_settings for all to authenticated
using (((select auth.uid()) is not null and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'))
with check (((select auth.uid()) is not null and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'));

-- Replaces the whole list in one transaction (the admin CSV import). It also revokes every
-- active link, so no client keeps reading prices that changed; sellers send new links.
create or replace function public.replace_price_list(p_items jsonb, p_updated_on date, p_sectors text[])
returns integer language plpgsql security invoker set search_path = '' as $$
declare v_count integer;
begin
  if auth.uid() is null or coalesce(auth.jwt()->'app_metadata'->>'role', '') <> 'admin' then
    raise exception 'Admin session required' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 2000 then
    raise exception 'Invalid price list';
  end if;
  -- Serialize publication against link creation and status changes.
  perform pg_advisory_xact_lock(74291, 1);
  delete from public.price_list_items where true;
  insert into public.price_list_items (sort, sector, family, name, model, price, price_per, pack_type, pack_qty, pack_area, is_new, image)
  select ordinality, btrim(i->>'sector'), btrim(i->>'family'), btrim(i->>'name'), coalesce(btrim(i->>'model'), ''),
    (i->>'price')::numeric, coalesce(i->>'price_per', ''), coalesce(btrim(i->>'pack_type'), ''),
    (i->>'pack_qty')::integer, (i->>'pack_area')::numeric,
    coalesce((i->>'is_new')::boolean, false), coalesce(btrim(i->>'image'), '')
  from jsonb_array_elements(p_items) with ordinality as t(i, ordinality);
  get diagnostics v_count = row_count;
  update public.price_list_settings set updated_on = coalesce(p_updated_on, current_date), sectors = coalesce(p_sectors, sectors) where id = 1;
  update public.price_list_links
  set invalidated = true,
      revoked_at = case when expires_at is null or expires_at > now() then coalesce(revoked_at, now()) else revoked_at end
  where not invalidated;
  return v_count;
end;
$$;
revoke all on function public.replace_price_list(jsonb, date, text[]) from public;
grant execute on function public.replace_price_list(jsonb, date, text[]) to authenticated;

-- Links: one per client, so each link can be revoked and measured on its own.
create table if not exists public.price_list_links (
  id uuid primary key default gen_random_uuid(),
  token text not null unique default translate(encode(extensions.gen_random_bytes(12), 'base64'), '+/', '-_'),
  label text not null check (length(btrim(label)) between 1 and 120),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
alter table public.price_list_links enable row level security;
revoke all on public.price_list_links from anon, authenticated;
grant select, insert, update, delete on public.price_list_links to authenticated;
drop policy if exists "Admin price links" on public.price_list_links;
create policy "Admin price links" on public.price_list_links for all to authenticated
using (((select auth.uid()) is not null and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'))
with check (((select auth.uid()) is not null and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'));
-- A link stops working at expires_at (null: never; links made before expiry existed).
alter table public.price_list_links add column if not exists expires_at timestamptz;
alter table public.price_list_links add column if not exists invalidated boolean not null default false;
-- Who made the link: null for admins, the seller's account and username otherwise.
alter table public.price_list_links add column if not exists created_by uuid;
alter table public.price_list_links add column if not exists seller text;
create index if not exists price_list_links_created_by on public.price_list_links (created_by);
drop policy if exists "Seller own links" on public.price_list_links;
create policy "Seller own links" on public.price_list_links for select to authenticated
using (((select auth.uid()) is not null and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'seller' and created_by = (select auth.uid())));

-- The only way to create a link. Admins may pass null days for a link that never expires.
-- Sellers get at most 30 links a day, so a stolen session cannot flood the table.
create or replace function public.create_price_list_link(p_label text, p_days integer default 7)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_role text := coalesce(auth.jwt()->'app_metadata'->>'role', '');
  v_label text := btrim(coalesce(p_label, ''));
  v_link public.price_list_links;
begin
  if auth.uid() is null or v_role not in ('admin', 'seller') then
    raise exception 'Panel session required' using errcode = '42501';
  end if;
  if length(v_label) not between 1 and 120 then
    raise exception 'Invalid label' using errcode = '22023';
  end if;
  if (p_days is null and v_role <> 'admin') or p_days not between 1 and 90 then
    raise exception 'Invalid duration' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock_shared(74291, 1);
  if v_role = 'seller' then
    perform pg_advisory_xact_lock(74292, hashtext(auth.uid()::text));
  end if;
  if v_role = 'seller' and (
    select count(*) from public.price_list_links where created_by = auth.uid() and created_at > now() - interval '1 day'
  ) >= 30 then
    raise exception 'Daily link limit reached' using errcode = '54000';
  end if;
  insert into public.price_list_links (label, expires_at, created_by, seller)
  values (
    v_label,
    case when p_days is not null then now() + make_interval(days => p_days) end,
    case when v_role = 'seller' then auth.uid() end,
    case when v_role = 'seller' then coalesce(nullif(auth.jwt()->'app_metadata'->>'username', ''), 'vendedor') end
  )
  returning * into v_link;
  return jsonb_build_object(
    'id', v_link.id, 'token', v_link.token, 'label', v_link.label, 'created_at', v_link.created_at,
    'revoked_at', v_link.revoked_at, 'expires_at', v_link.expires_at, 'seller', v_link.seller, 'invalidated', v_link.invalidated
  );
end;
$$;
revoke all on function public.create_price_list_link(text, integer) from public;
grant execute on function public.create_price_list_link(text, integer) to authenticated;

-- Switches a link off or back on: admins any link, sellers only their own.
create or replace function public.set_price_list_link_revoked(p_id uuid, p_revoked boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_role text := coalesce(auth.jwt()->'app_metadata'->>'role', '');
begin
  if auth.uid() is null or v_role not in ('admin', 'seller') then
    raise exception 'Panel session required' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock_shared(74291, 1);
  update public.price_list_links
  set revoked_at = case when p_revoked then coalesce(revoked_at, now()) end
  where id = p_id and not invalidated and (v_role = 'admin' or created_by = auth.uid());
  if not found then
    raise exception 'Link not found' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.set_price_list_link_revoked(uuid, boolean) from public;
grant execute on function public.set_price_list_link_revoked(uuid, boolean) to authenticated;

-- Events -------------------------------------------------------------------
create table if not exists public.site_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind text not null,
  source text not null default 'site' check (source in ('site', 'price_list')),
  product_id bigint,
  item_id bigint,
  query text check (length(query) <= 80),
  results integer,
  link_id uuid references public.price_list_links(id) on delete set null,
  session_id text check (length(session_id) <= 64)
);
-- Whole-site traffic: which section was opened and, on a visit's first page,
-- where the visitor came from.
alter table public.site_events add column if not exists page text;
alter table public.site_events add column if not exists channel text;
-- Uploads renumber price items, so the item's name and model are kept on the event itself.
alter table public.site_events add column if not exists item_label text;
-- Admin and seller activity on a client link: it counts for that link, never in the site metrics.
alter table public.site_events add column if not exists from_panel boolean not null default false;
alter table public.site_events drop constraint if exists site_events_kind_check;
alter table public.site_events add constraint site_events_kind_check
  check (kind in ('page_view', 'product_view', 'search', 'price_list_view', 'price_item_view', 'whatsapp_click', 'quote_add'));
alter table public.site_events drop constraint if exists site_events_page_check;
alter table public.site_events add constraint site_events_page_check
  check (page is null or page in ('home', 'catalog', 'product', 'about', 'videos', 'support', 'price_list', 'other'));
alter table public.site_events drop constraint if exists site_events_channel_check;
alter table public.site_events add constraint site_events_channel_check
  check (channel is null or channel in ('direct', 'google', 'search', 'instagram', 'facebook', 'whatsapp', 'youtube', 'price_list', 'other'));
create index if not exists site_events_created_at on public.site_events (created_at);
alter table public.site_events enable row level security;
revoke all on public.site_events from anon, authenticated;
grant select, delete on public.site_events to authenticated;
drop policy if exists "Admin events" on public.site_events;
create policy "Admin events" on public.site_events for all to authenticated
using (((select auth.uid()) is not null and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'));

-- Crawlers, headless browsers and scripts are not visitors. PostgREST passes the
-- request headers, so a request whose user agent names a bot or automation tool,
-- or that sends none, records nothing. Without request headers (plain SQL) it is not automated.
create or replace function public.is_automated_request()
returns boolean language sql stable set search_path = '' as $$
  select headers is not null and coalesce(headers ->> 'user-agent', '') ~* '^$|compatible;[^)]*(bot|crawl|spider)|[a-z]bot/|crawl|spider|slurp|\+https?://|headless|lighthouse|pagespeed|playwright|puppeteer|selenium|webdriver|phantomjs|cypress|^(curl|wget|python|node|undici|axios|go-http-client|java|okhttp|bun|deno|postman|insomnia)([/ ]|$)'
  from (select nullif(current_setting('request.headers', true), '')::jsonb as headers) request
$$;
revoke all on function public.is_automated_request() from public, anon, authenticated;

-- Resolves an active link; null for unknown, revoked or expired tokens.
create or replace function public.price_list_link_id(p_token text)
returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.price_list_links
  where p_token is not null and length(p_token) <= 64 and token = p_token and revoked_at is null and not invalidated
    and (expires_at is null or expires_at > now())
$$;
revoke all on function public.price_list_link_id(text) from public, anon, authenticated;

-- The only public read of prices. Returns null when the link is not active.
create or replace function public.get_price_list(p_token text, p_session text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_link uuid := public.price_list_link_id(p_token);
begin
  if v_link is null then return null; end if;
  -- Bots and automated browsers are never counted; the site sends no session from a browser
  -- it does not count. Admin and seller opens count for the link and are marked from_panel.
  if p_session is not null and not public.is_automated_request() and (select count(*) from public.site_events where created_at > now() - interval '1 hour') < 5000 then
    insert into public.site_events (kind, source, link_id, session_id, from_panel)
    values ('price_list_view', 'price_list', v_link, nullif(left(p_session, 64), ''),
      coalesce(auth.jwt()->'app_metadata'->>'role', '') in ('admin', 'seller'));
  end if;
  return jsonb_build_object(
    'updated_on', (select updated_on from public.price_list_settings where id = 1),
    'sectors', (select to_jsonb(sectors) from public.price_list_settings where id = 1),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'sector', sector, 'family', family, 'name', name, 'model', model,
        'price', price, 'price_per', price_per, 'pack_type', pack_type, 'pack_qty', pack_qty,
        'pack_area', pack_area, 'is_new', is_new, 'image', image
      ) order by sort, id)
      from public.price_list_items
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.get_price_list(text, text) from public;
grant execute on function public.get_price_list(text, text) to anon, authenticated;

-- The only public write of events. Invalid input is ignored rather than raised,
-- so tracking never breaks a page. The hourly cap protects free-tier storage.
drop function if exists public.track_site_event(text, text, bigint, bigint, text, integer, text, text);
create or replace function public.track_site_event(
  p_kind text, p_source text default 'site', p_product_id bigint default null, p_item_id bigint default null,
  p_query text default null, p_results integer default null, p_session text default null, p_token text default null,
  p_page text default null, p_channel text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_query text := nullif(lower(btrim(left(p_query, 80))), '');
  v_link uuid := public.price_list_link_id(p_token);
  v_panel boolean := coalesce(auth.jwt()->'app_metadata'->>'role', '') in ('admin', 'seller');
begin
  -- Admins and sellers only record what they do through a client link.
  if v_panel and v_link is null then return; end if;
  if public.is_automated_request() then return; end if;
  if p_kind is null or p_kind not in ('page_view', 'product_view', 'price_item_view', 'search', 'whatsapp_click', 'quote_add') then return; end if;
  if p_kind = 'page_view' and (p_page is null or p_page not in ('home', 'catalog', 'product', 'about', 'videos', 'support', 'price_list', 'other')) then return; end if;
  if p_source is null or p_source not in ('site', 'price_list') then return; end if;
  -- Price-list activity only counts when it comes from an active link.
  if (p_source = 'price_list' or p_kind = 'price_item_view') and v_link is null then return; end if;
  if p_kind in ('product_view', 'quote_add') and not exists (select 1 from public.products where id = p_product_id) then return; end if;
  if p_kind = 'price_item_view' and not exists (select 1 from public.price_list_items where id = p_item_id) then return; end if;
  if p_kind = 'search' and (v_query is null or length(v_query) < 2) then return; end if;
  if (select count(*) from public.site_events where created_at > now() - interval '1 hour') >= 5000 then return; end if;
  insert into public.site_events (kind, source, product_id, item_id, item_label, query, results, link_id, session_id, page, channel, from_panel)
  values (
    p_kind, p_source,
    case when p_kind in ('product_view', 'quote_add') then p_product_id end,
    case when p_kind = 'price_item_view' then p_item_id end,
    case when p_kind = 'price_item_view' then (select name || case when model <> '' then ' · ' || model else '' end from public.price_list_items where id = p_item_id) end,
    case when p_kind = 'search' then v_query end,
    case when p_kind = 'search' then greatest(0, least(p_results, 10000)) end,
    v_link,
    left(p_session, 64),
    case when p_kind = 'page_view' then p_page end,
    case when p_kind = 'page_view' and p_channel in ('direct', 'google', 'search', 'instagram', 'facebook', 'whatsapp', 'youtube', 'price_list', 'other') then p_channel end,
    v_panel
  );
end;
$$;
revoke all on function public.track_site_event(text, text, bigint, bigint, text, integer, text, text, text, text) from public;
grant execute on function public.track_site_event(text, text, bigint, bigint, text, integer, text, text, text, text) to anon, authenticated;

-- Per-link numbers: every link for admins, only their own for sellers.
create or replace function public.price_list_link_metrics(p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_role text := coalesce(auth.jwt()->'app_metadata'->>'role', '');
  v_since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
  v_report jsonb;
begin
  if auth.uid() is null or v_role not in ('admin', 'seller') then
    raise exception 'Panel session required' using errcode = '42501';
  end if;
  select coalesce((
    select jsonb_agg(jsonb_build_object(
      'link_id', l.link_id, 'opens', l.opens, 'visitors', l.visitors, 'item_views', l.item_views,
      'product_views', l.product_views, 'whatsapp_clicks', l.clicks, 'last_seen', l.last_seen,
      'top_items', coalesce((
        select jsonb_agg(jsonb_build_object('label', label, 'source', source, 'views', views) order by views desc)
        from (
          select label, source, sum(views)::integer as views from (
            select e.item_label as label, 'lista' as source, count(*) as views
            from public.site_events e
            where e.created_at >= v_since and e.link_id = l.link_id and e.kind = 'price_item_view' and e.item_label is not null
            group by e.item_label
            union all
            select p.model as label, 'web' as source, count(*) as views
            from public.site_events e join public.products p on p.id = e.product_id
            where e.created_at >= v_since and e.link_id = l.link_id and e.kind = 'product_view' and e.product_id is not null
            group by p.model
          ) viewed group by label, source order by views desc limit 8
        ) ti
      ), '[]'::jsonb),
      'searches', coalesce((
        select jsonb_agg(jsonb_build_object('query', query, 'count', n) order by n desc)
        from (
          select query, count(*) as n
          from public.site_events
          where created_at >= v_since and link_id = l.link_id and kind = 'search' and query is not null
          group by query order by n desc limit 8
        ) ls
      ), '[]'::jsonb)
    ) order by l.opens desc)
    from (
      select link_id,
        count(*) filter (where kind = 'price_list_view') as opens,
        count(distinct session_id) as visitors,
        count(*) filter (where kind = 'price_item_view') as item_views,
        count(*) filter (where kind = 'product_view') as product_views,
        count(*) filter (where kind = 'whatsapp_click') as clicks,
        max(created_at) as last_seen
      from public.site_events
      where created_at >= v_since and link_id is not null
        and (v_role = 'admin' or link_id in (select id from public.price_list_links where created_by = auth.uid()))
      group by link_id
    ) l
  ), '[]'::jsonb) into v_report;
  return v_report;
end;
$$;
revoke all on function public.price_list_link_metrics(integer) from public;
grant execute on function public.price_list_link_metrics(integer) to authenticated;

-- Admin report, aggregated in the database so the panel never downloads raw events.
create or replace function public.site_metrics(p_days integer default 30)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if auth.uid() is null or coalesce(auth.jwt()->'app_metadata'->>'role', '') <> 'admin' then
    raise exception 'Admin session required' using errcode = '42501';
  end if;
  -- Admin and seller activity (from_panel) only shows in the price-list numbers.
  return jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'product_views', count(*) filter (where kind = 'product_view' and not from_panel),
        'price_item_views', count(*) filter (where kind = 'price_item_view' and not from_panel),
        'searches', count(*) filter (where kind = 'search' and not from_panel),
        'price_list_views', count(*) filter (where kind = 'price_list_view'),
        'whatsapp_clicks', count(*) filter (where kind = 'whatsapp_click' and not from_panel),
        'quote_adds', count(*) filter (where kind = 'quote_add' and not from_panel),
        'page_views', count(*) filter (where kind = 'page_view' and not from_panel),
        'visits', count(*) filter (where kind = 'page_view' and channel is not null and not from_panel),
        'visitors', count(distinct session_id) filter (where not from_panel)
      ) from public.site_events where created_at >= v_since
    ),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'views', views, 'visitors', visitors) order by day)
      from (
        select (created_at at time zone 'America/Argentina/Buenos_Aires')::date as day,
          count(*) filter (where kind = 'page_view') as views,
          count(distinct session_id) as visitors
        from public.site_events where created_at >= v_since and not from_panel group by 1
      ) d
    ), '[]'::jsonb),
    -- The first day anything was recorded, whatever the period: the panel greys out the days before it.
    'tracking_since', (
      select (min(created_at) at time zone 'America/Argentina/Buenos_Aires')::date from public.site_events
    ),
    'top_products', coalesce((
      select jsonb_agg(jsonb_build_object('label', p.model, 'views', e.views, 'quote_adds', e.adds) order by e.views desc, e.adds desc)
      from (
        select product_id, count(*) filter (where kind = 'product_view') as views, count(*) filter (where kind = 'quote_add') as adds
        from public.site_events
        where created_at >= v_since and not from_panel and kind in ('product_view', 'quote_add') and product_id is not null
        group by product_id order by views desc, adds desc limit 15
      ) e join public.products p on p.id = e.product_id
    ), '[]'::jsonb),
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object('page', page, 'views', n) order by n desc)
      from (
        select page, count(*) as n from public.site_events
        where created_at >= v_since and not from_panel and kind = 'page_view' and page is not null
        group by page
      ) pg
    ), '[]'::jsonb),
    'channels', coalesce((
      select jsonb_agg(jsonb_build_object('channel', channel, 'visits', n) order by n desc)
      from (
        select channel, count(*) as n from public.site_events
        where created_at >= v_since and not from_panel and kind = 'page_view' and channel is not null
        group by channel
      ) ch
    ), '[]'::jsonb),
    'top_categories', coalesce((
      select jsonb_agg(jsonb_build_object('label', c.name, 'views', e.views) order by e.views desc)
      from (
        select p.category_id, count(*) as views
        from public.site_events e join public.products p on p.id = e.product_id
        where e.created_at >= v_since and not e.from_panel and e.kind = 'product_view' and p.category_id is not null
        group by p.category_id order by views desc limit 10
      ) e join public.categories c on c.id = e.category_id
    ), '[]'::jsonb),
    'top_price_items', coalesce((
      select jsonb_agg(jsonb_build_object('label', item_label, 'views', views) order by views desc)
      from (
        select item_label, count(*) as views
        from public.site_events
        where created_at >= v_since and kind = 'price_item_view' and item_label is not null
        group by item_label order by views desc limit 15
      ) e
    ), '[]'::jsonb),
    'top_searches', coalesce((
      select jsonb_agg(jsonb_build_object('query', query, 'count', n, 'results', results) order by n desc)
      from (
        select query, count(*) as n, min(results) as results
        from public.site_events where created_at >= v_since and not from_panel and kind = 'search'
        group by query order by n desc limit 15
      ) s
    ), '[]'::jsonb),
    'empty_searches', coalesce((
      select jsonb_agg(jsonb_build_object('query', query, 'count', n) order by n desc)
      from (
        select query, count(*) as n
        from public.site_events where created_at >= v_since and not from_panel and kind = 'search' and results = 0
        group by query order by n desc limit 15
      ) s
    ), '[]'::jsonb),
    'links', public.price_list_link_metrics(p_days)
  );
end;
$$;
revoke all on function public.site_metrics(integer) from public;
grant execute on function public.site_metrics(integer) to authenticated;

-- Retention: run when storage gets tight, or schedule it with pg_cron.
create or replace function public.prune_site_events(p_keep_days integer default 365)
returns bigint language sql security invoker set search_path = '' as $$
  with gone as (delete from public.site_events where created_at < now() - make_interval(days => greatest(30, p_keep_days)) returning 1)
  select count(*) from gone
$$;
revoke all on function public.prune_site_events(integer) from public;
grant execute on function public.prune_site_events(integer) to authenticated;
commit;
