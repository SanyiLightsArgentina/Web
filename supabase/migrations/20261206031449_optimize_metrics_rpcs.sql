create or replace function public.price_list_link_metrics(p_days integer default 30)
returns jsonb
language plpgsql stable security definer
set search_path to ''
as $$
declare
  v_role text := coalesce(auth.jwt()->'app_metadata'->>'role', '');
  v_since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if auth.uid() is null or v_role not in ('admin', 'seller') then
    raise exception 'Panel session required' using errcode = '42501';
  end if;

  return (
    with scoped as materialized (
      select link_id, session_id, kind, created_at, product_id, item_label, query
      from public.site_events
      where created_at >= v_since and link_id is not null
        and (v_role = 'admin' or link_id in (select id from public.price_list_links where created_by = auth.uid()))
    ),
    -- Collapse repeat events by session before counting distinct visitors per link.
    link_sessions as (
      select link_id, session_id,
        count(*) filter (where kind = 'price_list_view') as opens,
        count(*) filter (where kind = 'price_item_view') as item_views,
        count(*) filter (where kind = 'product_view') as product_views,
        count(*) filter (where kind = 'whatsapp_click') as clicks,
        max(created_at) as last_seen
      from scoped where link_id is not null
      group by link_id, session_id
    ),
    link_stats as (
      select link_id,
        sum(opens)::bigint as opens, count(session_id) as visitors,
        sum(item_views)::bigint as item_views, sum(product_views)::bigint as product_views,
        sum(clicks)::bigint as clicks, max(last_seen) as last_seen
      from link_sessions
      group by link_id
    ),
    -- Resolve product labels after counting views, keeping list and web items separate.
    item_counts as (
      select link_id,
        case when kind = 'price_item_view' then item_label else p.model end as label,
        case when kind = 'price_item_view' then 'lista' else 'web' end as source,
        views::integer
      from (
        select link_id, kind,
          case when kind = 'price_item_view' then item_label end as item_label,
          case when kind = 'product_view' then product_id end as product_id,
          count(*) as views
        from scoped
        where link_id is not null and ((kind = 'price_item_view' and item_label is not null)
          or (kind = 'product_view' and product_id is not null))
        group by 1, 2, 3, 4
      ) e
      left join public.products p on p.id = e.product_id
      where kind = 'price_item_view' or p.id is not null
    ),
    ranked_items as (
      select *, row_number() over (partition by link_id order by views desc) as rank
      from item_counts
    ),
    link_items as (
      select link_id, jsonb_agg(jsonb_build_object('label', label, 'source', source, 'views', views)
        order by views desc) as items
      from ranked_items where rank <= 8 group by link_id
    ),
    ranked_searches as (
      select link_id, query, count(*) as n,
        row_number() over (partition by link_id order by count(*) desc) as rank
      from scoped
      where link_id is not null and kind = 'search' and query is not null
      group by link_id, query
    ),
    link_searches as (
      select link_id, jsonb_agg(jsonb_build_object('query', query, 'count', n) order by n desc) as searches
      from ranked_searches where rank <= 8 group by link_id
    ),
    links as (
      select coalesce(jsonb_agg(jsonb_build_object(
        'link_id', l.link_id, 'opens', l.opens, 'visitors', l.visitors, 'item_views', l.item_views,
        'product_views', l.product_views, 'whatsapp_clicks', l.clicks, 'last_seen', l.last_seen,
        'top_items', coalesce(i.items, '[]'::jsonb), 'searches', coalesce(s.searches, '[]'::jsonb)
      ) order by l.opens desc), '[]'::jsonb) as report
      from link_stats l
      left join link_items i using (link_id)
      left join link_searches s using (link_id)
    )
    select report from links
  );
end;
$$;

create or replace function public.site_metrics(p_days integer default 30)
returns jsonb
language plpgsql stable security invoker
set search_path to ''
as $$
declare
  v_since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if auth.uid() is null or coalesce(auth.jwt()->'app_metadata'->>'role', '') <> 'admin' then
    raise exception 'Admin session required' using errcode = '42501';
  end if;
  -- Admin and seller activity (from_panel) only shows in the price-list numbers.
  -- The link aggregates below mirror price_list_link_metrics over this shared,
  -- RLS-filtered event set. The link RPC separately scopes sellers to their own links.
  return (
    with scoped as materialized (
      select link_id, session_id, kind, created_at, product_id, item_label, query, results, page, channel, from_panel
      from public.site_events where created_at >= v_since
    ),
    searches as (
      select query, count(*) as n, min(results) as results, count(*) filter (where results = 0) as empty
      from scoped where not from_panel and kind = 'search'
      group by query
    ),
    product_counts as (
      select product_id,
        count(*) filter (where kind = 'product_view') as views,
        count(*) filter (where kind = 'quote_add') as adds
      from scoped where not from_panel and kind in ('product_view', 'quote_add') and product_id is not null
      group by product_id
    ),
    visitor_sessions as (
      select session_id from scoped where not from_panel and session_id is not null group by session_id
    ),
    day_sessions as (
      select (created_at at time zone 'America/Argentina/Buenos_Aires')::date as day, session_id,
        count(*) filter (where kind = 'page_view') as views
      from scoped where not from_panel
      group by 1, 2
    ),
    product_stats as (
      select counts.*, p.id as catalog_id, p.model, p.category_id
      from product_counts counts left join public.products p on p.id = counts.product_id
    ),
    -- Collapse repeat events by session before counting distinct visitors per link.
    link_sessions as (
      select link_id, session_id,
        count(*) filter (where kind = 'price_list_view') as opens,
        count(*) filter (where kind = 'price_item_view') as item_views,
        count(*) filter (where kind = 'product_view') as product_views,
        count(*) filter (where kind = 'whatsapp_click') as clicks,
        max(created_at) as last_seen
      from scoped where link_id is not null
      group by link_id, session_id
    ),
    link_stats as (
      select link_id,
        sum(opens)::bigint as opens, count(session_id) as visitors,
        sum(item_views)::bigint as item_views, sum(product_views)::bigint as product_views,
        sum(clicks)::bigint as clicks, max(last_seen) as last_seen
      from link_sessions
      group by link_id
    ),
    -- Resolve product labels after counting views, keeping list and web items separate.
    item_counts as (
      select link_id,
        case when kind = 'price_item_view' then item_label else p.model end as label,
        case when kind = 'price_item_view' then 'lista' else 'web' end as source,
        views::integer
      from (
        select link_id, kind,
          case when kind = 'price_item_view' then item_label end as item_label,
          case when kind = 'product_view' then product_id end as product_id,
          count(*) as views
        from scoped
        where link_id is not null and ((kind = 'price_item_view' and item_label is not null)
          or (kind = 'product_view' and product_id is not null))
        group by 1, 2, 3, 4
      ) e
      left join public.products p on p.id = e.product_id
      where kind = 'price_item_view' or p.id is not null
    ),
    ranked_items as (
      select *, row_number() over (partition by link_id order by views desc) as rank
      from item_counts
    ),
    link_items as (
      select link_id, jsonb_agg(jsonb_build_object('label', label, 'source', source, 'views', views)
        order by views desc) as items
      from ranked_items where rank <= 8 group by link_id
    ),
    ranked_searches as (
      select link_id, query, count(*) as n,
        row_number() over (partition by link_id order by count(*) desc) as rank
      from scoped
      where link_id is not null and kind = 'search' and query is not null
      group by link_id, query
    ),
    link_searches as (
      select link_id, jsonb_agg(jsonb_build_object('query', query, 'count', n) order by n desc) as searches
      from ranked_searches where rank <= 8 group by link_id
    ),
    links as (
      select coalesce(jsonb_agg(jsonb_build_object(
        'link_id', l.link_id, 'opens', l.opens, 'visitors', l.visitors, 'item_views', l.item_views,
        'product_views', l.product_views, 'whatsapp_clicks', l.clicks, 'last_seen', l.last_seen,
        'top_items', coalesce(i.items, '[]'::jsonb), 'searches', coalesce(s.searches, '[]'::jsonb)
      ) order by l.opens desc), '[]'::jsonb) as report
      from link_stats l
      left join link_items i using (link_id)
      left join link_searches s using (link_id)
    )
    select jsonb_build_object(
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
          'visitors', (select count(*) from visitor_sessions)
        ) from scoped
      ),
      'daily', coalesce((
        select jsonb_agg(jsonb_build_object('day', day, 'views', views, 'visitors', visitors) order by day)
        from (
          select day, sum(views)::bigint as views, count(session_id) as visitors
          from day_sessions group by day
        ) d
      ), '[]'::jsonb),
      -- The first day anything was recorded, whatever the period: the panel greys out the days before it.
      'tracking_since', (
        select (min(created_at) at time zone 'America/Argentina/Buenos_Aires')::date from public.site_events
      ),
      'top_products', coalesce((
        select jsonb_agg(jsonb_build_object('label', model, 'views', views, 'quote_adds', adds) order by views desc, adds desc)
        from (
          -- Rank before excluding deleted products, as in the original report.
          select model, views, adds, catalog_id from product_stats order by views desc, adds desc limit 15
        ) e where catalog_id is not null
      ), '[]'::jsonb),
      'pages', coalesce((
        select jsonb_agg(jsonb_build_object('page', page, 'views', n) order by n desc)
        from (
          select page, count(*) as n from scoped
          where not from_panel and kind = 'page_view' and page is not null
          group by page
        ) pg
      ), '[]'::jsonb),
      'channels', coalesce((
        select jsonb_agg(jsonb_build_object('channel', channel, 'visits', n) order by n desc)
        from (
          select channel, count(*) as n from scoped
          where not from_panel and kind = 'page_view' and channel is not null
          group by channel
        ) ch
      ), '[]'::jsonb),
      'top_categories', coalesce((
        select jsonb_agg(jsonb_build_object('label', c.name, 'views', e.views) order by e.views desc)
        from (
          select category_id, sum(views)::bigint as views
          from product_stats where category_id is not null and views > 0
          group by category_id order by views desc limit 10
        ) e join public.categories c on c.id = e.category_id
      ), '[]'::jsonb),
      'top_price_items', coalesce((
        select jsonb_agg(jsonb_build_object('label', item_label, 'views', views) order by views desc)
        from (
          select item_label, count(*) as views
          from scoped
          where kind = 'price_item_view' and item_label is not null
          group by item_label order by views desc limit 15
        ) e
      ), '[]'::jsonb),
      'top_searches', coalesce((
        select jsonb_agg(jsonb_build_object('query', query, 'count', n, 'results', results) order by n desc)
        from (
          select query, n, results from searches order by n desc limit 15
        ) s
      ), '[]'::jsonb),
      'empty_searches', coalesce((
        select jsonb_agg(jsonb_build_object('query', query, 'count', n) order by n desc)
        from (
          select query, empty as n from searches where empty > 0 order by n desc limit 15
        ) s
      ), '[]'::jsonb),
      'links', (select report from links)
    )
  );
end;
$$;
