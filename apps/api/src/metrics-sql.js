// The Site metrics and price-list link reports. D1 does the counting because its query time is not Worker CPU:
// aggregating a year of events in JavaScript takes several times the 10 ms that
// Workers Free allows. Rankings break ties by label so reloads never reorder.

// Admin and seller activity (from_panel) only shows in the price-list numbers.
const SCOPED = `scoped as materialized (
  select link_id, session_id, kind, created_at, product_id, item_label, query, results, page,
    channel, from_panel
  from site_events where created_at >= ?1
)`

const LINK_CTES = `
  link_events as (
    select * from scoped where link_id is not null
      and (?2 is null or link_id in (select id from price_list_links where created_by = ?2))
  ),
  link_stats as (
    select link_id,
      count(*) filter (where kind = 'price_list_view') as opens,
      count(distinct session_id) as visitors,
      count(*) filter (where kind = 'price_item_view') as item_views,
      count(*) filter (where kind = 'product_view') as product_views,
      count(*) filter (where kind = 'whatsapp_click') as clicks,
      max(created_at) as last_seen
    from link_events group by link_id
  ),
  item_counts as (
    select link_id, item_label as label, 'lista' as source, count(*) as views
    from link_events where kind = 'price_item_view' and item_label is not null
    group by link_id, item_label
    union all
    select e.link_id, p.model, 'web', count(*)
    from link_events e join products p on p.id = e.product_id
    where e.kind = 'product_view' group by e.link_id, p.id
  ),
  ranked_items as (
    select *, row_number() over (partition by link_id order by views desc, label) as rank
    from item_counts
  ),
  ranked_searches as (
    select link_id, query, count(*) as n,
      row_number() over (partition by link_id order by count(*) desc, query) as rank
    from link_events where kind = 'search' and query is not null group by link_id, query
  )`

const LINKS = `(
  select json_group_array(json_object(
    'link_id', link_id, 'opens', opens, 'visitors', visitors, 'item_views', item_views,
    'product_views', product_views, 'whatsapp_clicks', clicks, 'last_seen', last_seen,
    'top_items', (
      select json_group_array(json_object('label', label, 'source', source, 'views', views)
        order by rank)
      from ranked_items i where i.link_id = l.link_id and rank <= 8
    ),
    'searches', (
      select json_group_array(json_object('query', query, 'count', n) order by rank)
      from ranked_searches s where s.link_id = l.link_id and rank <= 8
    )
  ) order by opens desc, link_id) from link_stats l
)`

const SITE_REPORT = `with ${SCOPED}, ${LINK_CTES},
  public_events as materialized (select * from scoped where not from_panel),
  searches as (
    select query, count(*) as n, min(results) as results,
      count(*) filter (where results = 0) as empty
    from public_events where kind = 'search' group by query
  ),
  product_stats as (
    select e.product_id, p.id as catalog_id, p.model, p.category_id,
      count(*) filter (where kind = 'product_view') as views,
      count(*) filter (where kind = 'quote_add') as adds
    from public_events e left join products p on p.id = e.product_id
    where kind in ('product_view', 'quote_add') and product_id is not null
    group by e.product_id
  )
select json_object(
  'totals', (
    select json_object(
      'product_views', count(*) filter (where kind = 'product_view' and not from_panel),
      'price_item_views', count(*) filter (where kind = 'price_item_view' and not from_panel),
      'searches', count(*) filter (where kind = 'search' and not from_panel),
      'price_list_views', count(*) filter (where kind = 'price_list_view'),
      'whatsapp_clicks', count(*) filter (where kind = 'whatsapp_click' and not from_panel),
      'quote_adds', count(*) filter (where kind = 'quote_add' and not from_panel),
      'page_views', count(*) filter (where kind = 'page_view' and not from_panel),
      'visits', count(*) filter (where kind = 'page_view' and channel is not null and not from_panel),
      'visitors', count(distinct case when not from_panel then session_id end)
    ) from scoped
  ),
  'daily', (
    select json_group_array(json_object('day', day, 'views', views, 'visitors', visitors)
      order by day)
    from (
      -- Buenos Aires is UTC-3 all year.
      select date(created_at, '-3 hours') as day,
        count(*) filter (where kind = 'page_view') as views,
        count(distinct session_id) as visitors
      from public_events group by 1
    )
  ),
  'tracking_since', (select date(min(created_at), '-3 hours') from site_events),
  'top_products', (
    select json_group_array(json_object('label', model, 'views', views, 'quote_adds', adds)
      order by views desc, adds desc, model)
    -- Rank before excluding deleted products, as the RPC does.
    from (select * from product_stats order by views desc, adds desc, model limit 15)
    where catalog_id is not null
  ),
  'pages', (
    select json_group_array(json_object('page', page, 'views', n) order by n desc, page)
    from (
      select page, count(*) as n from public_events
      where kind = 'page_view' and page is not null group by page
    )
  ),
  'channels', (
    select json_group_array(json_object('channel', channel, 'visits', n) order by n desc, channel)
    from (
      select channel, count(*) as n from public_events
      where kind = 'page_view' and channel is not null group by channel
    )
  ),
  'top_categories', (
    select json_group_array(json_object('label', name, 'views', views) order by views desc, name)
    from (
      select c.name, sum(s.views) as views from product_stats s join categories c on c.id = s.category_id
      where s.views > 0 group by c.id order by 2 desc, 1 limit 10
    )
  ),
  'top_price_items', (
    select json_group_array(json_object('label', item_label, 'views', views)
      order by views desc, item_label)
    from (
      select item_label, count(*) as views from scoped
      where kind = 'price_item_view' and item_label is not null
      group by item_label order by 2 desc, 1 limit 15
    )
  ),
  'top_searches', (
    select json_group_array(json_object('query', query, 'count', n, 'results', results)
      order by n desc, query)
    from (select * from searches order by n desc, query limit 15)
  ),
  'empty_searches', (
    select json_group_array(json_object('query', query, 'count', empty) order by empty desc, query)
    from (select * from searches where empty > 0 order by empty desc, query limit 15)
  ),
  'links', ${LINKS}
) as report`

const LINK_REPORT = `with ${SCOPED}, ${LINK_CTES} select ${LINKS} as report`

// Daily web-vitals rows summed in D1: fetching every row and grouping it in
// the Worker took ~209 ms of CPU over 180 days, over the 10 ms Free limit.
// The Worker only turns the ~20-50 summed groups into p75s (metrics.js).
// Rankings break ties by label so reloads never reorder.
const WEB_VITALS = `with
  grouped as (
    select route, release, renderer, metric, sum(samples) as samples,
      json_array(
        sum(coalesce(buckets->>0, 0)), sum(coalesce(buckets->>1, 0)),
        sum(coalesce(buckets->>2, 0)), sum(coalesce(buckets->>3, 0)),
        sum(coalesce(buckets->>4, 0)), sum(coalesce(buckets->>5, 0)),
        sum(coalesce(buckets->>6, 0)), sum(coalesce(buckets->>7, 0)),
        sum(coalesce(buckets->>8, 0)), sum(coalesce(buckets->>9, 0)),
        sum(coalesce(buckets->>10, 0)), sum(coalesce(buckets->>11, 0)),
        sum(coalesce(buckets->>12, 0)), sum(coalesce(buckets->>13, 0)),
        sum(coalesce(buckets->>14, 0)), sum(coalesce(buckets->>15, 0)),
        sum(coalesce(buckets->>16, 0))
      ) as buckets
    from web_vitals_daily where day >= ?1
    group by route, release, renderer, metric
  ),
  attribution_totals as (
    select metric, attribution, sum(samples) as samples
    from web_vitals_daily where day >= ?1 and attribution <> ''
    group by metric, attribution
  )
select json_object(
  'since', (select min(day) from web_vitals_daily where day >= ?1),
  'groups', (
    select coalesce(json_group_array(json_object(
      'route', route, 'release', release, 'renderer', renderer, 'metric', metric,
      'samples', samples, 'buckets', json(buckets)
    ) order by route, release, renderer, metric), '[]')
    from grouped
  ),
  'attribution', (
    select coalesce(json_group_array(json_object(
      'metric', metric, 'attribution', attribution, 'samples', samples
    ) order by samples desc, metric, attribution), '[]')
    from (select * from attribution_totals order by samples desc, metric, attribution limit 20)
  )
) as report`

/** The admin's site report since an ISO instant, as JSON text. */
export function siteMetricsJson(d1, since) {
  return d1.prepare(SITE_REPORT).bind(since, null).first('report')
}

/** Per-link numbers as JSON text: every link, or only those `ownerId` created. */
export function linkMetricsJson(d1, since, ownerId = null) {
  return d1.prepare(LINK_REPORT).bind(since, ownerId).first('report')
}

/** Web-vitals groups summed in D1 since a Buenos Aires day (YYYY-MM-DD), as JSON text. */
export function webVitalsJson(d1, sinceDay) {
  return d1.prepare(WEB_VITALS).bind(sinceDay).first('report')
}
