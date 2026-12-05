-- Field web-vitals, rolled up per day, route template, release, renderer, metric and
-- element label. Never one row per event: each RPC call increments one histogram bucket,
-- so a full day of samples is a handful of small rows. Reads only return p75 estimates.
--
-- Privacy boundary: the client sends only the metric value, a route template such as
-- /producto/$model or /lista/$token (never the model or token), the commit SHA, the
-- renderer and a coarse element label. No URL, query string, referrer, user agent,
-- visitor id or session id reaches this table.

create table public.web_vitals_daily (
  day date not null,
  route text not null,
  release text not null,
  renderer text not null,
  metric text not null,
  attribution text not null default '',
  samples integer not null,
  buckets integer[] not null,
  constraint web_vitals_daily_pkey
    primary key (day, route, release, renderer, metric, attribution),
  constraint web_vitals_daily_route_check check (length(route) between 1 and 64),
  constraint web_vitals_daily_release_check check (length(release) between 1 and 40),
  constraint web_vitals_daily_renderer_check check (renderer in ('react-dom', 'redact')),
  constraint web_vitals_daily_metric_check check (metric in ('lcp', 'inp', 'cls', 'ttfb', 'nav')),
  constraint web_vitals_daily_attribution_check check (length(attribution) <= 80),
  constraint web_vitals_daily_samples_check check (samples > 0),
  constraint web_vitals_daily_buckets_check check (
    array_length(buckets, 1) = case when metric = 'cls' then 12 else 17 end
  )
);

alter table public.web_vitals_daily enable row level security;
revoke all on table public.web_vitals_daily from anon, authenticated;

-- Bucket upper bounds. The last bucket also catches everything above it.
--   duration metrics (lcp, inp, ttfb, nav), milliseconds:
--     100, 200, 300, 400, 500, 750, 1000, 1500, 2000, 2500, 3000, 4000,
--     5000, 8000, 10000, 30000, 60000
--   cls, unitless:
--     0.01, 0.025, 0.05, 0.075, 0.1, 0.15, 0.2, 0.25, 0.5, 1, 2, 5
create function public.web_vitals_bucket_upper(p_metric text, p_bucket integer)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case
    when p_metric = 'cls' then
      (array[0.01, 0.025, 0.05, 0.075, 0.1, 0.15, 0.2, 0.25, 0.5, 1, 2, 5]::numeric[])[p_bucket]
    else
      (array[100, 200, 300, 400, 500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 8000, 10000, 30000, 60000]::numeric[])[p_bucket]
  end
$$;

create function public.web_vitals_bucket_index(p_metric text, p_value double precision)
returns integer
language sql
immutable
set search_path = ''
as $$
  select coalesce((
    select bucket
    from unnest(
      case
        when p_metric = 'cls' then array[0.01, 0.025, 0.05, 0.075, 0.1, 0.15, 0.2, 0.25, 0.5, 1, 2, 5]::numeric[]
        else array[100, 200, 300, 400, 500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 8000, 10000, 30000, 60000]::numeric[]
      end
    ) with ordinality as bounds(upper, bucket)
    where p_value <= upper
    order by bucket
    limit 1
  ), case when p_metric = 'cls' then 12 else 17 end)
$$;

-- Called by the public site with the anon key. Filters mirror track_site_event:
-- crawlers, headless/test browsers and panel accounts are not counted.
create function public.record_web_vital(
  p_metric text,
  p_value double precision,
  p_route text,
  p_release text,
  p_renderer text,
  p_attribution text default ''
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_release text := left(coalesce(p_release, ''), 40);
  v_attribution text := left(lower(coalesce(p_attribution, '')), 80);
  v_buckets integer[];
begin
  -- Panel accounts are not site visitors; their activity is measured elsewhere.
  if coalesce(auth.jwt()->'app_metadata'->>'role', '') in ('admin', 'seller') then return; end if;
  if public.is_automated_request() then return; end if;
  if p_metric is null or p_metric not in ('lcp', 'inp', 'cls', 'ttfb', 'nav') then return; end if;
  if p_value is null or p_value < 0 or p_value > 3600000 or p_value::text in ('NaN', 'Infinity', '-Infinity') then return; end if;
  if p_route is null or length(p_route) > 64
    or not (p_route = '/' or p_route ~ '^/([a-z0-9-]+|\$[a-z]*)(/([a-z0-9-]+|\$[a-z]*))*$') then
    return;
  end if;
  if v_release !~ '^[A-Za-z0-9._-]{1,40}$' then v_release := 'dev'; end if;
  if p_renderer is null or p_renderer not in ('react-dom', 'redact') then return; end if;
  if v_attribution <> '' and v_attribution !~ '^[a-z0-9#._-]+$' then v_attribution := ''; end if;
  -- Free-tier guard: the whole day stops at 20k samples (10% sampling ≈ 200k page loads).
  if (select coalesce(sum(samples), 0) from public.web_vitals_daily where day = v_day) >= 20000 then
    return;
  end if;

  v_buckets := array_fill(0, array[
    case when p_metric = 'cls' then 12 else 17 end
  ]);
  v_buckets[public.web_vitals_bucket_index(p_metric, p_value)] := 1;

  insert into public.web_vitals_daily as current
    (day, route, release, renderer, metric, attribution, samples, buckets)
  values
    (v_day, p_route, v_release, p_renderer, p_metric, v_attribution, 1, v_buckets)
  on conflict (day, route, release, renderer, metric, attribution) do update
  set samples = current.samples + 1,
      buckets = (
        select array_agg(existing + added order by bucket)
        from unnest(current.buckets, excluded.buckets) with ordinality as b(existing, added, bucket)
      );

  -- Retention cap: aggregated rows older than 400 days are pruned on the write path.
  delete from public.web_vitals_daily where day < v_day - 399;
end;
$$;

-- Admin-only report: p75 per route template, release and renderer, plus the element
-- labels that show up most often. p75 is the upper bound of the bucket that crosses 75%.
create function public.web_vitals_metrics(p_days integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days integer := greatest(1, least(coalesce(p_days, 30), 365));
  v_since date := (now() at time zone 'America/Argentina/Buenos_Aires')::date - (v_days - 1);
  v_report jsonb;
begin
  if auth.uid() is null or coalesce(auth.jwt()->'app_metadata'->>'role', '') <> 'admin' then
    raise exception 'Admin session required' using errcode = '42501';
  end if;

  with scoped as (
    select * from public.web_vitals_daily where day >= v_since
  ),
  bucket_totals as (
    select route, release, renderer, metric, bucket, sum(n)::bigint as n
    from scoped, unnest(buckets) with ordinality as t(n, bucket)
    group by route, release, renderer, metric, bucket
  ),
  ranked as (
    select route, release, renderer, metric, bucket,
      sum(n) over (partition by route, release, renderer, metric order by bucket) as running,
      sum(n) over (partition by route, release, renderer, metric) as total
    from bucket_totals
  ),
  p75 as (
    select distinct on (route, release, renderer, metric)
      route, release, renderer, metric, total, bucket
    from ranked
    where running >= total * 0.75
    order by route, release, renderer, metric, bucket
  )
  select jsonb_build_object(
    'since', (select min(day)::text from scoped),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'route', route,
        'release', release,
        'renderer', renderer,
        'metric', metric,
        'samples', total,
        'p75', public.web_vitals_bucket_upper(metric, bucket::integer)
      ) order by route, release, renderer, metric)
      from p75
    ), '[]'::jsonb),
    'attribution', coalesce((
      select jsonb_agg(jsonb_build_object(
        'metric', metric,
        'attribution', attribution,
        'samples', n
      ) order by n desc)
      from (
        select metric, attribution, sum(samples)::bigint as n
        from scoped
        where attribution <> ''
        group by metric, attribution
        order by n desc
        limit 20
      ) labels
    ), '[]'::jsonb)
  ) into v_report;

  return v_report;
end;
$$;

-- Kept for ops, like prune_site_events. record_web_vital already enforces the cap.
create function public.prune_web_vitals(p_keep_days integer default 400)
returns bigint
language sql
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.web_vitals_daily
    where day < (now() at time zone 'America/Argentina/Buenos_Aires')::date - (greatest(30, least(p_keep_days, 730)) - 1)
    returning 1
  )
  select count(*) from gone
$$;

revoke all on function public.web_vitals_bucket_upper(text, integer) from public;
revoke all on function public.web_vitals_bucket_index(text, double precision) from public;
revoke all on function public.record_web_vital(text, double precision, text, text, text, text) from public;
revoke all on function public.web_vitals_metrics(integer) from public;
revoke all on function public.prune_web_vitals(integer) from public;

grant execute on function public.web_vitals_bucket_upper(text, integer) to anon, authenticated, service_role;
grant execute on function public.web_vitals_bucket_index(text, double precision) to anon, authenticated, service_role;
grant execute on function public.record_web_vital(text, double precision, text, text, text, text) to anon, authenticated, service_role;
grant execute on function public.web_vitals_metrics(integer) to authenticated, service_role;
grant execute on function public.prune_web_vitals(integer) to service_role;
