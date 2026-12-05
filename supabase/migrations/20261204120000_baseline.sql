-- Baseline of the production schema (project sanyi, ref yxldaywdnpzpfeftctpr), taken 2026-12-04.
-- It replays what production already had: never re-apply it to the linked project.
-- Applied to production history with `supabase migration repair --status applied 20261204120000`.
-- Every change after this one is a new `supabase migration new <name>` file.


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "public";


ALTER SCHEMA "public" OWNER TO "pg_database_owner";


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE OR REPLACE FUNCTION "public"."create_price_list_link"("p_label" "text", "p_days" integer DEFAULT 7) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."create_price_list_link"("p_label" "text", "p_days" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_price_list"("p_token" "text", "p_session" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."get_price_list"("p_token" "text", "p_session" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_automated_request"() RETURNS boolean
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $_$
  select headers is not null and coalesce(headers ->> 'user-agent', '') ~* '^$|compatible;[^)]*(bot|crawl|spider)|[a-z]bot/|crawl|spider|slurp|\+https?://|headless|lighthouse|pagespeed|playwright|puppeteer|selenium|webdriver|phantomjs|cypress|^(curl|wget|python|node|undici|axios|go-http-client|java|okhttp|bun|deno|postman|insomnia)([/ ]|$)'
  from (select nullif(current_setting('request.headers', true), '')::jsonb as headers) request
$_$;


ALTER FUNCTION "public"."is_automated_request"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."price_list_link_id"("p_token" "text") RETURNS "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select id from public.price_list_links
  where p_token is not null and length(p_token) <= 64 and token = p_token and revoked_at is null and not invalidated
    and (expires_at is null or expires_at > now())
$$;


ALTER FUNCTION "public"."price_list_link_id"("p_token" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."price_list_link_metrics"("p_days" integer DEFAULT 30) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."price_list_link_metrics"("p_days" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."prune_site_events"("p_keep_days" integer DEFAULT 365) RETURNS bigint
    LANGUAGE "sql"
    SET "search_path" TO ''
    AS $$
  with gone as (delete from public.site_events where created_at < now() - make_interval(days => greatest(30, p_keep_days)) returning 1)
  select count(*) from gone
$$;


ALTER FUNCTION "public"."prune_site_events"("p_keep_days" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."replace_price_list"("p_items" "jsonb", "p_updated_on" "date", "p_sectors" "text"[]) RETURNS integer
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."replace_price_list"("p_items" "jsonb", "p_updated_on" "date", "p_sectors" "text"[]) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."save_site_section"("p_key" "text", "p_value" "jsonb") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $_$
begin
  if auth.uid() is null or coalesce(auth.jwt()->'app_metadata'->>'role', '') <> 'admin' then
    raise exception 'Admin session required' using errcode = '42501';
  end if;
  if p_key is null or p_key not in ('hero', 'videos', 'contact', 'category_order', 'clients') or p_value is null then
    raise exception 'Invalid setting';
  end if;
  if octet_length(p_value::text) > 262144 then raise exception 'Content too large'; end if;
  if p_key in ('hero', 'category_order', 'clients') and jsonb_typeof(p_value) <> 'array' then raise exception 'Expected array'; end if;
  if p_key in ('videos', 'contact') and jsonb_typeof(p_value) <> 'object' then raise exception 'Expected object'; end if;
  if p_key = 'hero' then
    if jsonb_array_length(p_value) < 1 or exists (
      select 1 from jsonb_array_elements(p_value) s
      where coalesce(s->>'type', '') not in ('image', 'video')
        or coalesce(s->>'src', '') !~ '^https?://'
        or coalesce(s->>'title', '') = ''
        or coalesce(s->>'productRoute', '') !~ '^/[^/]'
    ) then raise exception 'Invalid hero slides'; end if;
  end if;
  if p_key = 'videos' then
    if jsonb_typeof(p_value->'items') is distinct from 'array' or coalesce(p_value->>'channelUrl', '') !~ '^https?://' then raise exception 'Invalid videos'; end if;
    if exists (select 1 from jsonb_array_elements(p_value->'items') v where coalesce(v->>'title', '') = '' or coalesce(v->>'url', '') !~ '^https?://') then raise exception 'Invalid video'; end if;
  end if;
  if p_key = 'contact' and (
    coalesce(p_value->>'phone', '') !~ '^[0-9]{8,15}$'
    or coalesce(p_value->>'phoneLabel', '') = ''
    or coalesce(p_value->>'email', '') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or coalesce(p_value->>'instagram', '') !~ '^https?://'
    or coalesce(p_value->>'facebook', '') !~ '^https?://'
  ) then raise exception 'Invalid contact'; end if;
  if p_key = 'category_order' and exists (
    select 1 from jsonb_array_elements_text(p_value) v where v !~ '^[1-9][0-9]*$'
  ) then raise exception 'Invalid category IDs'; end if;
  if p_key = 'clients' then
    if jsonb_array_length(p_value) > 100 then raise exception 'Too many clients'; end if;
    if exists (
      select 1 from jsonb_array_elements(p_value) c
      where jsonb_typeof(c) is distinct from 'object'
        or jsonb_typeof(c->'id') is distinct from 'string' or coalesce(c->>'id', '') = ''
        or jsonb_typeof(c->'company') is distinct from 'string'
        or length(btrim(coalesce(c->>'company', ''))) not between 1 and 160
        or jsonb_typeof(c->'logo') is distinct from 'string'
        or jsonb_typeof(c->'link') is distinct from 'string'
        or (coalesce(c->>'logo', '') <> '' and c->>'logo' !~ '^https?://')
        or (coalesce(c->>'link', '') <> '' and c->>'link' !~ '^https?://')
    ) then raise exception 'Invalid clients'; end if;
    if (select count(distinct c->>'id') from jsonb_array_elements(p_value) c) <> jsonb_array_length(p_value) then
      raise exception 'Duplicate client IDs';
    end if;
  end if;
  insert into public.site_settings (key, value) values (p_key, p_value)
  on conflict (key) do update set value = excluded.value, updated_at = now();
end;
$_$;


ALTER FUNCTION "public"."save_site_section"("p_key" "text", "p_value" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_price_list_link_revoked"("p_id" "uuid", "p_revoked" boolean) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."set_price_list_link_revoked"("p_id" "uuid", "p_revoked" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."site_metrics"("p_days" integer DEFAULT 30) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."site_metrics"("p_days" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."track_site_event"("p_kind" "text", "p_source" "text" DEFAULT 'site'::"text", "p_product_id" bigint DEFAULT NULL::bigint, "p_item_id" bigint DEFAULT NULL::bigint, "p_query" "text" DEFAULT NULL::"text", "p_results" integer DEFAULT NULL::integer, "p_session" "text" DEFAULT NULL::"text", "p_token" "text" DEFAULT NULL::"text", "p_page" "text" DEFAULT NULL::"text", "p_channel" "text" DEFAULT NULL::"text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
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


ALTER FUNCTION "public"."track_site_event"("p_kind" "text", "p_source" "text", "p_product_id" bigint, "p_item_id" bigint, "p_query" "text", "p_results" integer, "p_session" "text", "p_token" "text", "p_page" "text", "p_channel" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."update_updated_at_column"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."update_updated_at_column"() OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."categories" (
    "id" integer NOT NULL,
    "name" character varying(100) NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."categories" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."categories_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."categories_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."categories_id_seq" OWNED BY "public"."categories"."id";



CREATE TABLE IF NOT EXISTS "public"."price_list_items" (
    "id" bigint NOT NULL,
    "sort" integer DEFAULT 0 NOT NULL,
    "sector" "text" NOT NULL,
    "family" "text" NOT NULL,
    "name" "text" NOT NULL,
    "model" "text" DEFAULT ''::"text" NOT NULL,
    "price" numeric(12,2),
    "is_new" boolean DEFAULT false NOT NULL,
    "image" "text" DEFAULT ''::"text" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "price_per" "text" DEFAULT ''::"text" NOT NULL,
    "pack_type" "text" DEFAULT ''::"text" NOT NULL,
    "pack_qty" integer,
    "pack_area" numeric(8,2),
    CONSTRAINT "price_list_items_family_check" CHECK ((("length"("btrim"("family")) >= 1) AND ("length"("btrim"("family")) <= 60))),
    CONSTRAINT "price_list_items_image_check" CHECK ((("image" = ''::"text") OR ("image" ~ '^(https://|/)'::"text"))),
    CONSTRAINT "price_list_items_model_check" CHECK (("length"("model") <= 80)),
    CONSTRAINT "price_list_items_name_check" CHECK ((("length"("btrim"("name")) >= 1) AND ("length"("btrim"("name")) <= 160))),
    CONSTRAINT "price_list_items_pack_area_check" CHECK ((("pack_area" IS NULL) OR ("pack_area" > (0)::numeric))),
    CONSTRAINT "price_list_items_pack_qty_check" CHECK ((("pack_qty" IS NULL) OR (("pack_qty" >= 1) AND ("pack_qty" <= 100000)))),
    CONSTRAINT "price_list_items_pack_type_check" CHECK (("length"("pack_type") <= 40)),
    CONSTRAINT "price_list_items_price_check" CHECK ((("price" IS NULL) OR ("price" >= (0)::numeric))),
    CONSTRAINT "price_list_items_price_per_check" CHECK (("price_per" = ANY (ARRAY[''::"text", 'unit'::"text", 'pack'::"text", 'kit'::"text"]))),
    CONSTRAINT "price_list_items_sector_check" CHECK ((("length"("btrim"("sector")) >= 1) AND ("length"("btrim"("sector")) <= 60)))
);


ALTER TABLE "public"."price_list_items" OWNER TO "postgres";


ALTER TABLE "public"."price_list_items" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."price_list_items_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."price_list_links" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "token" "text" DEFAULT "translate"("encode"("extensions"."gen_random_bytes"(12), 'base64'::"text"), '+/'::"text", '-_'::"text") NOT NULL,
    "label" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "revoked_at" timestamp with time zone,
    "expires_at" timestamp with time zone,
    "invalidated" boolean DEFAULT false NOT NULL,
    "created_by" "uuid",
    "seller" "text",
    CONSTRAINT "price_list_links_label_check" CHECK ((("length"("btrim"("label")) >= 1) AND ("length"("btrim"("label")) <= 120)))
);


ALTER TABLE "public"."price_list_links" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."price_list_settings" (
    "id" integer DEFAULT 1 NOT NULL,
    "updated_on" "date" DEFAULT CURRENT_DATE NOT NULL,
    "sectors" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    CONSTRAINT "price_list_settings_id_check" CHECK (("id" = 1))
);


ALTER TABLE "public"."price_list_settings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."products" (
    "id" integer NOT NULL,
    "model" character varying(255) NOT NULL,
    "description" "text" NOT NULL,
    "images" "text"[] DEFAULT '{}'::"text"[],
    "contents" "text"[] DEFAULT '{}'::"text"[],
    "videos" "text"[] DEFAULT '{}'::"text"[],
    "new" boolean DEFAULT false,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "technical_description" "text",
    "category_id" integer
);


ALTER TABLE "public"."products" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."products_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."products_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."products_id_seq" OWNED BY "public"."products"."id";



CREATE TABLE IF NOT EXISTS "public"."site_events" (
    "id" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "kind" "text" NOT NULL,
    "source" "text" DEFAULT 'site'::"text" NOT NULL,
    "product_id" bigint,
    "item_id" bigint,
    "query" "text",
    "results" integer,
    "link_id" "uuid",
    "session_id" "text",
    "page" "text",
    "channel" "text",
    "item_label" "text",
    "from_panel" boolean DEFAULT false NOT NULL,
    CONSTRAINT "site_events_channel_check" CHECK ((("channel" IS NULL) OR ("channel" = ANY (ARRAY['direct'::"text", 'google'::"text", 'search'::"text", 'instagram'::"text", 'facebook'::"text", 'whatsapp'::"text", 'youtube'::"text", 'price_list'::"text", 'other'::"text"])))),
    CONSTRAINT "site_events_kind_check" CHECK (("kind" = ANY (ARRAY['page_view'::"text", 'product_view'::"text", 'search'::"text", 'price_list_view'::"text", 'price_item_view'::"text", 'whatsapp_click'::"text", 'quote_add'::"text"]))),
    CONSTRAINT "site_events_page_check" CHECK ((("page" IS NULL) OR ("page" = ANY (ARRAY['home'::"text", 'catalog'::"text", 'product'::"text", 'about'::"text", 'videos'::"text", 'support'::"text", 'price_list'::"text", 'other'::"text"])))),
    CONSTRAINT "site_events_query_check" CHECK (("length"("query") <= 80)),
    CONSTRAINT "site_events_session_id_check" CHECK (("length"("session_id") <= 64)),
    CONSTRAINT "site_events_source_check" CHECK (("source" = ANY (ARRAY['site'::"text", 'price_list'::"text"])))
);


ALTER TABLE "public"."site_events" OWNER TO "postgres";


ALTER TABLE "public"."site_events" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."site_events_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."site_settings" (
    "key" "text" NOT NULL,
    "value" "jsonb" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "site_settings_key_check" CHECK (("key" = ANY (ARRAY['hero'::"text", 'videos'::"text", 'contact'::"text", 'category_order'::"text", 'clients'::"text"])))
);


ALTER TABLE "public"."site_settings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."users" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "username" character varying(50) NOT NULL,
    "password_hash" character varying(255) NOT NULL,
    "role" character varying(20) DEFAULT 'user'::character varying,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    CONSTRAINT "users_role_check" CHECK ((("role")::"text" = ANY ((ARRAY['admin'::character varying, 'user'::character varying])::"text"[])))
);


ALTER TABLE "public"."users" OWNER TO "postgres";


ALTER TABLE ONLY "public"."categories" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."categories_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."products" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."products_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."categories"
    ADD CONSTRAINT "categories_name_key" UNIQUE ("name");



ALTER TABLE ONLY "public"."categories"
    ADD CONSTRAINT "categories_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."price_list_items"
    ADD CONSTRAINT "price_list_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."price_list_links"
    ADD CONSTRAINT "price_list_links_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."price_list_links"
    ADD CONSTRAINT "price_list_links_token_key" UNIQUE ("token");



ALTER TABLE ONLY "public"."price_list_settings"
    ADD CONSTRAINT "price_list_settings_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "products_model_key" UNIQUE ("model");



ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "products_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."site_events"
    ADD CONSTRAINT "site_events_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."site_settings"
    ADD CONSTRAINT "site_settings_pkey" PRIMARY KEY ("key");



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "users_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "users_username_key" UNIQUE ("username");



CREATE INDEX "idx_categories_name" ON "public"."categories" USING "btree" ("name");



CREATE INDEX "idx_products_category_id" ON "public"."products" USING "btree" ("category_id");



CREATE INDEX "idx_products_created_at" ON "public"."products" USING "btree" ("created_at");



CREATE INDEX "idx_products_model" ON "public"."products" USING "btree" ("model");



CREATE INDEX "idx_products_new" ON "public"."products" USING "btree" ("new");



CREATE INDEX "idx_products_technical_description" ON "public"."products" USING "gin" ("to_tsvector"('"spanish"'::"regconfig", "technical_description"));



CREATE INDEX "idx_users_role" ON "public"."users" USING "btree" ("role");



CREATE INDEX "idx_users_username" ON "public"."users" USING "btree" ("username");



CREATE INDEX "price_list_links_created_by" ON "public"."price_list_links" USING "btree" ("created_by");



CREATE INDEX "site_events_created_at" ON "public"."site_events" USING "btree" ("created_at");



CREATE OR REPLACE TRIGGER "update_products_updated_at" BEFORE UPDATE ON "public"."products" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



CREATE OR REPLACE TRIGGER "update_users_updated_at" BEFORE UPDATE ON "public"."users" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();



ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "fk_products_category_id" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id");



ALTER TABLE ONLY "public"."site_events"
    ADD CONSTRAINT "site_events_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "public"."price_list_links"("id") ON DELETE SET NULL;



CREATE POLICY "Admin catalog write" ON "public"."categories" TO "authenticated" USING (((( SELECT "auth"."uid"() AS "uid") IS NOT NULL) AND (((( SELECT "auth"."jwt"() AS "jwt") -> 'app_metadata'::"text") ->> 'role'::"text") = 'admin'::"text"))) WITH CHECK (((( SELECT "auth"."uid"() AS "uid") IS NOT NULL) AND (((( SELECT "auth"."jwt"() AS "jwt") -> 'app_metadata'::"text") ->> 'role'::"text") = 'admin'::"text")));



CREATE POLICY "Admin catalog write" ON "public"."products" TO "authenticated" USING (((( SELECT "auth"."uid"() AS "uid") IS NOT NULL) AND (((( SELECT "auth"."jwt"() AS "jwt") -> 'app_metadata'::"text") ->> 'role'::"text") = 'admin'::"text"))) WITH CHECK (((( SELECT "auth"."uid"() AS "uid") IS NOT NULL) AND (((( SELECT "auth"."jwt"() AS "jwt") -> 'app_metadata'::"text") ->> 'role'::"text") = 'admin'::"text")));



CREATE POLICY "Admin events" ON "public"."site_events" TO "authenticated" USING (((( SELECT "auth"."uid"() AS "uid") IS NOT NULL) AND (((( SELECT "auth"."jwt"() AS "jwt") -> 'app_metadata'::"text") ->> 'role'::"text") = 'admin'::"text")));



CREATE POLICY "Admin price items" ON "public"."price_list_items" TO "authenticated" USING (((( SELECT "auth"."uid"() AS "uid") IS NOT NULL) AND (((( SELECT "auth"."jwt"() AS "jwt") -> 'app_metadata'::"text") ->> 'role'::"text") = 'admin'::"text"))) WITH CHECK (((( SELECT "auth"."uid"() AS "uid") IS NOT NULL) AND (((( SELECT "auth"."jwt"() AS "jwt") -> 'app_metadata'::"text") ->> 'role'::"text") = 'admin'::"text")));



CREATE POLICY "Admin price links" ON "public"."price_list_links" TO "authenticated" USING (((( SELECT "auth"."uid"() AS "uid") IS NOT NULL) AND (((( SELECT "auth"."jwt"() AS "jwt") -> 'app_metadata'::"text") ->> 'role'::"text") = 'admin'::"text"))) WITH CHECK (((( SELECT "auth"."uid"() AS "uid") IS NOT NULL) AND (((( SELECT "auth"."jwt"() AS "jwt") -> 'app_metadata'::"text") ->> 'role'::"text") = 'admin'::"text")));



CREATE POLICY "Admin price settings" ON "public"."price_list_settings" TO "authenticated" USING (((( SELECT "auth"."uid"() AS "uid") IS NOT NULL) AND (((( SELECT "auth"."jwt"() AS "jwt") -> 'app_metadata'::"text") ->> 'role'::"text") = 'admin'::"text"))) WITH CHECK (((( SELECT "auth"."uid"() AS "uid") IS NOT NULL) AND (((( SELECT "auth"."jwt"() AS "jwt") -> 'app_metadata'::"text") ->> 'role'::"text") = 'admin'::"text")));



CREATE POLICY "Admin settings write" ON "public"."site_settings" TO "authenticated" USING (((( SELECT "auth"."uid"() AS "uid") IS NOT NULL) AND (((( SELECT "auth"."jwt"() AS "jwt") -> 'app_metadata'::"text") ->> 'role'::"text") = 'admin'::"text"))) WITH CHECK (((( SELECT "auth"."uid"() AS "uid") IS NOT NULL) AND (((( SELECT "auth"."jwt"() AS "jwt") -> 'app_metadata'::"text") ->> 'role'::"text") = 'admin'::"text")));



CREATE POLICY "Public catalog read" ON "public"."categories" FOR SELECT TO "authenticated", "anon" USING (true);



CREATE POLICY "Public catalog read" ON "public"."products" FOR SELECT TO "authenticated", "anon" USING (true);



CREATE POLICY "Public site content" ON "public"."site_settings" FOR SELECT TO "authenticated", "anon" USING (true);



CREATE POLICY "Seller own links" ON "public"."price_list_links" FOR SELECT TO "authenticated" USING (((( SELECT "auth"."uid"() AS "uid") IS NOT NULL) AND (((( SELECT "auth"."jwt"() AS "jwt") -> 'app_metadata'::"text") ->> 'role'::"text") = 'seller'::"text") AND ("created_by" = ( SELECT "auth"."uid"() AS "uid"))));



ALTER TABLE "public"."categories" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."price_list_items" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."price_list_links" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."price_list_settings" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."products" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."site_events" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."site_settings" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."users" ENABLE ROW LEVEL SECURITY;


GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



REVOKE ALL ON FUNCTION "public"."create_price_list_link"("p_label" "text", "p_days" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."create_price_list_link"("p_label" "text", "p_days" integer) TO "anon";
GRANT ALL ON FUNCTION "public"."create_price_list_link"("p_label" "text", "p_days" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_price_list_link"("p_label" "text", "p_days" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_price_list"("p_token" "text", "p_session" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."get_price_list"("p_token" "text", "p_session" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."get_price_list"("p_token" "text", "p_session" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_price_list"("p_token" "text", "p_session" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_automated_request"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."is_automated_request"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."price_list_link_id"("p_token" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."price_list_link_id"("p_token" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."price_list_link_metrics"("p_days" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."price_list_link_metrics"("p_days" integer) TO "anon";
GRANT ALL ON FUNCTION "public"."price_list_link_metrics"("p_days" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."price_list_link_metrics"("p_days" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."prune_site_events"("p_keep_days" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."prune_site_events"("p_keep_days" integer) TO "anon";
GRANT ALL ON FUNCTION "public"."prune_site_events"("p_keep_days" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."prune_site_events"("p_keep_days" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."replace_price_list"("p_items" "jsonb", "p_updated_on" "date", "p_sectors" "text"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."replace_price_list"("p_items" "jsonb", "p_updated_on" "date", "p_sectors" "text"[]) TO "anon";
GRANT ALL ON FUNCTION "public"."replace_price_list"("p_items" "jsonb", "p_updated_on" "date", "p_sectors" "text"[]) TO "authenticated";
GRANT ALL ON FUNCTION "public"."replace_price_list"("p_items" "jsonb", "p_updated_on" "date", "p_sectors" "text"[]) TO "service_role";



REVOKE ALL ON FUNCTION "public"."save_site_section"("p_key" "text", "p_value" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."save_site_section"("p_key" "text", "p_value" "jsonb") TO "anon";
GRANT ALL ON FUNCTION "public"."save_site_section"("p_key" "text", "p_value" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."save_site_section"("p_key" "text", "p_value" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."set_price_list_link_revoked"("p_id" "uuid", "p_revoked" boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."set_price_list_link_revoked"("p_id" "uuid", "p_revoked" boolean) TO "anon";
GRANT ALL ON FUNCTION "public"."set_price_list_link_revoked"("p_id" "uuid", "p_revoked" boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_price_list_link_revoked"("p_id" "uuid", "p_revoked" boolean) TO "service_role";



REVOKE ALL ON FUNCTION "public"."site_metrics"("p_days" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."site_metrics"("p_days" integer) TO "anon";
GRANT ALL ON FUNCTION "public"."site_metrics"("p_days" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."site_metrics"("p_days" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."track_site_event"("p_kind" "text", "p_source" "text", "p_product_id" bigint, "p_item_id" bigint, "p_query" "text", "p_results" integer, "p_session" "text", "p_token" "text", "p_page" "text", "p_channel" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."track_site_event"("p_kind" "text", "p_source" "text", "p_product_id" bigint, "p_item_id" bigint, "p_query" "text", "p_results" integer, "p_session" "text", "p_token" "text", "p_page" "text", "p_channel" "text") TO "anon";
GRANT ALL ON FUNCTION "public"."track_site_event"("p_kind" "text", "p_source" "text", "p_product_id" bigint, "p_item_id" bigint, "p_query" "text", "p_results" integer, "p_session" "text", "p_token" "text", "p_page" "text", "p_channel" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."track_site_event"("p_kind" "text", "p_source" "text", "p_product_id" bigint, "p_item_id" bigint, "p_query" "text", "p_results" integer, "p_session" "text", "p_token" "text", "p_page" "text", "p_channel" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."update_updated_at_column"() TO "anon";
GRANT ALL ON FUNCTION "public"."update_updated_at_column"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."update_updated_at_column"() TO "service_role";



GRANT ALL ON TABLE "public"."categories" TO "service_role";
GRANT SELECT ON TABLE "public"."categories" TO "anon";
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE "public"."categories" TO "authenticated";



GRANT ALL ON SEQUENCE "public"."categories_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."categories_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."categories_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."price_list_items" TO "service_role";
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE "public"."price_list_items" TO "authenticated";



GRANT ALL ON SEQUENCE "public"."price_list_items_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."price_list_items_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."price_list_items_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."price_list_links" TO "service_role";
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE "public"."price_list_links" TO "authenticated";



GRANT ALL ON TABLE "public"."price_list_settings" TO "service_role";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."price_list_settings" TO "authenticated";



GRANT ALL ON TABLE "public"."products" TO "service_role";
GRANT SELECT ON TABLE "public"."products" TO "anon";
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE "public"."products" TO "authenticated";



GRANT ALL ON SEQUENCE "public"."products_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."products_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."products_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."site_events" TO "service_role";
GRANT SELECT,DELETE ON TABLE "public"."site_events" TO "authenticated";



GRANT ALL ON SEQUENCE "public"."site_events_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."site_events_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."site_events_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."site_settings" TO "service_role";
GRANT SELECT ON TABLE "public"."site_settings" TO "anon";
GRANT SELECT,INSERT,UPDATE ON TABLE "public"."site_settings" TO "authenticated";



GRANT ALL ON TABLE "public"."users" TO "service_role";



ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";






