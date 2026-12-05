# Field web-vitals

Issue #36. Real visitors report LCP, INP, CLS and TTFB with attribution, tagged with a
route template, the release and the renderer. The admin **Métricas** tab shows p75 per
route template, release and renderer.

## What is measured

- `web-vitals/attribution` (pinned `6.2.3`): LCP, INP, CLS, TTFB. Element attribution is
  reduced to a coarse label such as `img#hero`, `button.cta` or `div`; the library's own
  selectors are never sent.
- Cached client navigation to visible content (`nav`): the TanStack Router
  `onBeforeNavigate` event marks the start, and after `onRendered` the code waits two
  animation frames, takes a paint mark and records the duration. Only route changes after
  the first page load are measured.
- Soft navigations: `reportSoftNavs: true` lets Chromium report LCP/CLS/INP per SPA route
  where the browser supports the Soft Navigation API. The route is derived from the
  navigation URL and reduced to a template; the URL itself is never sent. Browsers without
  support still report the page-load metrics and the `nav` metric.

## Sampling, retention and limits

- **Sampling:** one in ten page loads (`WEB_VITALS_SAMPLE_RATE = 0.1`), chosen before any
  observer is registered. p75 is unaffected by uniform sampling; rows show the sample count.
- **Aggregation:** no row per event. `record_web_vital` increments one histogram bucket of a
  daily row keyed by day (Buenos Aires), route template, release, renderer, metric and element
  label. A full day is a handful of small rows, not thousands.
- **Free-tier guard:** the write stops after 20,000 samples per day (≈200,000 page loads at
  10% sampling), and keeps at most 400 days by pruning older rows on the write path.
  `prune_web_vitals()` (service role) is available for manual cleanup.
- **Read window:** the admin report clamps to 1–365 days.

## Privacy boundary

Sent: metric name, value, route template, commit SHA, renderer, coarse element label, server
day. Never sent: URL, path params (model or price-list token), query string, hash, referrer,
user agent, IP-derived data, visitor id, session id, free text. The table has RLS enabled, no
policies and no grants for `anon`/`authenticated`; only the two RPCs are reachable. Panel
accounts (admin/seller JWT) are rejected, crawlers and headless/test browsers are filtered by
the same `is_automated_request()` used by `track_site_event`, and the client skips them using
`isCountedVisit()` before loading `web-vitals`.

Route templates come from `routeTemplateFor(pathname)` in
[src/lib/site-metrics.ts](../../src/lib/site-metrics.ts): `/`, `/productos`,
`/producto/$model`, `/lista/$token`, `/about`, `/videos`, `/soporte`; the panel
(`/admin`, `/vendedores`) and redirects (`/products`, `/download-center`) are not measured;
anything else collapses to `/$`.

## Sink decision

**Supabase daily rollup**, not Vercel Speed Insights. Speed Insights is already installed and
keeps its dashboard, but it cannot attach the release, renderer, route template and element
attribution to a sample, and it has no query for the admin panel. The rollup keeps those
dimensions and is small enough for the free tier. No extra third-party script is added.

Schema: `supabase/migrations/20261205133342_web_vitals_daily.sql`
(`web_vitals_daily` table, `record_web_vital`, `web_vitals_metrics`, `prune_web_vitals`).

## Build settings

- **Release:** `bun run build` sets `VITE_RELEASE` from `VERCEL_GIT_COMMIT_SHA` on Vercel, or
  from an explicit `VITE_RELEASE`; locally it falls back to `dev`. No Vercel dashboard change is
  needed, and `vite.config.ts` is not touched.
- **Renderer:** `vite.config.ts` is not touched either. `bun run build` (and
  `bun run build:react-dom`) labels samples `react-dom`; `bun run build:redact` already passes
  `RENDERER=redact VITE_RENDERER=redact`, so the tag follows the renderer switch from #71.
  `src/vite-env.d.ts` declares both variables.

## Report

The admin card calls `web_vitals_metrics(days)` and displays a p75 table per route template,
release and renderer, plus the most frequent element labels. The same report can be run from
the SQL editor or `scripts/prod-query.sh`:

```sql
select public.web_vitals_metrics(30);
```

Raw p75 per route and release (upper bound of the bucket that crosses 75%):

```sql
with scoped as (
  select * from public.web_vitals_daily where day >= current_date - 29
),
bucket_totals as (
  select route, release, renderer, metric, bucket, sum(n)::bigint as n
  from scoped, unnest(buckets) with ordinality as t(n, bucket)
  group by 1, 2, 3, 4, 5
),
ranked as (
  select *,
    sum(n) over (partition by route, release, renderer, metric order by bucket) as running,
    sum(n) over (partition by route, release, renderer, metric) as total
  from bucket_totals
)
select distinct on (route, release, renderer, metric)
  route, release, renderer, metric, total as samples,
  public.web_vitals_bucket_upper(metric, bucket) as p75
from ranked
where running >= total * 0.75
order by route, release, renderer, metric, bucket;
```

Attribution counts for the period:

```sql
select metric, attribution, sum(samples) as samples
from public.web_vitals_daily
where day >= current_date - 29 and attribution <> ''
group by metric, attribution
order by samples desc;
```

Bucket boundaries (see the migration): LCP/INP/TTFB/nav upper bounds 100, 200, 300, 400,
500, 750, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 8000, 10000, 30000, 60000 ms; CLS
0.01, 0.025, 0.05, 0.075, 0.1, 0.15, 0.2, 0.25, 0.5, 1, 2, 5. p75 is the upper bound of the
bucket containing the 75th percentile, so it is conservative by at most one bucket.

## Evidence status

- Local: `bun run test:sql` covers write filtering, p75 and retention; `bun run dev:mock`
  seeds samples so the admin card and its p75 table can be checked; the app tests cover route
  templates, sampling, attribution, release/renderer labels and the store RPCs.
- Production: **pending the deploy.** The acceptance table with real samples must be produced
  after this PR reaches `main` (or from the Vercel preview, whose release shows the preview
  commit). Do not fill it with invented numbers.
