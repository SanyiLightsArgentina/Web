-- Behaviour of the field web-vitals rollup. Run by scripts/sql-test/run.sh after the
-- stub and every migration in supabase/migrations.
\set ON_ERROR_STOP 1
\o /dev/null
\set admin '{"sub":"00000000-0000-4000-8000-000000000001","app_metadata":{"role":"admin"}}'
\set seller '{"sub":"00000000-0000-4000-8000-000000000002","app_metadata":{"role":"seller","username":"juan"}}'

create or replace function public.test_check(ok boolean, message text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL: %', message; end if;
end $$;

-- A visitor ------------------------------------------------------------------
set role anon;
select set_config('request.headers', '{"user-agent":"Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"}', false);

do $$ begin
  perform 1 from public.web_vitals_daily;
  raise exception 'anon read web_vitals_daily';
exception when insufficient_privilege then null;
end $$;

do $$ begin
  insert into public.web_vitals_daily (day, route, release, renderer, metric, samples, buckets)
  values (current_date, '/', 'dev', 'react-dom', 'lcp', 1, array_fill(0, array[17]));
  raise exception 'anon inserted into web_vitals_daily';
exception when insufficient_privilege then null;
end $$;

do $$ begin
  perform public.web_vitals_metrics(30);
  raise exception 'anon read web_vitals_metrics';
exception when insufficient_privilege then null;
end $$;

-- LCP on a product template, four samples: p75 is the 3000 ms bucket.
select public.record_web_vital('lcp', 1000, '/producto/$model', 'abc1234', 'react-dom', 'img#hero');
select public.record_web_vital('lcp', 2000, '/producto/$model', 'abc1234', 'react-dom', 'img#hero');
select public.record_web_vital('lcp', 3000, '/producto/$model', 'abc1234', 'react-dom', 'img#hero');
select public.record_web_vital('lcp', 5000, '/producto/$model', 'abc1234', 'react-dom', 'img#hero');
-- Cached navigation, one sample.
select public.record_web_vital('nav', 150, '/producto/$model', 'abc1234', 'react-dom');
-- CLS on another template.
select public.record_web_vital('cls', 0.05, '/productos', 'abc1234', 'react-dom', 'div.grid');
select public.record_web_vital('cls', 0.2, '/productos', 'abc1234', 'react-dom', 'div.grid');
-- An attribution that is not a coarse element label is stored as empty, not as a URL.
select public.record_web_vital('ttfb', 120, '/productos', 'abc1234', 'react-dom', 'https://sanyi.com.ar/lista/secret-token');

-- Invalid shapes are dropped.
select public.record_web_vital('lcp', 1000, '/producto/SPL-LED-800', 'abc1234', 'react-dom');
select public.record_web_vital('lcp', 1000, '/lista/k7Qm2xVp9LrT4wNa', 'abc1234', 'react-dom');
select public.record_web_vital('lcp', 1000, 'not a route', 'abc1234', 'react-dom');
select public.record_web_vital('fcp', 1000, '/productos', 'abc1234', 'react-dom');
select public.record_web_vital('lcp', -1, '/productos', 'abc1234', 'react-dom');
select public.record_web_vital('lcp', 1000, '/productos', 'abc1234', 'unknown');

-- Headless browsers are not visitors.
select set_config('request.headers', '{"user-agent":"Mozilla/5.0 HeadlessChrome/131.0.0.0 Safari/537.36"}', false);
select public.record_web_vital('lcp', 1000, '/productos', 'abc1234', 'react-dom');
select set_config('request.headers', '{"user-agent":"Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1"}', false);

-- Panel accounts are not site visitors.
select set_config('request.jwt.claims', :'admin', false);
set role authenticated;
select public.record_web_vital('lcp', 1000, '/productos', 'abc1234', 'react-dom');
reset role;
select set_config('request.jwt.claims', '', false);

-- Totals and retention keep the table small and the raw shapes out.
do $$
begin
  assert (select count(*) from public.web_vitals_daily) = 4, 'invalid samples must be dropped';
  assert (select count(*) from public.web_vitals_daily where route like '%SPL%' or route like '%k7Q%') = 0, 'models and tokens must never be stored';
  assert (select attribution from public.web_vitals_daily where metric = 'ttfb') = '', 'a URL is not an element label';
  assert (select sum(samples) from public.web_vitals_daily where route = '/producto/$model' and metric = 'lcp') = 4, 'four LCP samples';
end $$;

-- The admin report ------------------------------------------------------------
select set_config('request.jwt.claims', :'admin', false);
set role authenticated;
select public.web_vitals_metrics(30) as report \gset
reset role;
select set_config('request.jwt.claims', '', false);

select public.test_check(
  (:'report'::jsonb) -> 'rows' @> '[{"route":"/producto/$model","release":"abc1234","renderer":"react-dom","metric":"lcp","samples":4,"p75":3000}]'::jsonb,
  'LCP p75 is the upper bound of the bucket that crosses 75%'
);
select public.test_check(
  (:'report'::jsonb) -> 'rows' @> '[{"route":"/producto/$model","metric":"nav","samples":1,"p75":200}]'::jsonb,
  'cached navigation to visible content is reported'
);
select public.test_check(
  (:'report'::jsonb) -> 'rows' @> '[{"route":"/productos","metric":"cls","samples":2,"p75":0.2}]'::jsonb,
  'CLS p75 uses its own bucket scale'
);
select public.test_check(
  (:'report'::jsonb) -> 'attribution' @> '[{"metric":"lcp","attribution":"img#hero","samples":4}]'::jsonb,
  'the LCP element is reported with its samples'
);
select public.test_check(
  (:'report'::jsonb) -> 'rows' @> '[{"route":"/producto/$model","release":"abc1234"}]'::jsonb,
  'the release is part of every row'
);

-- Sellers cannot read the field report.
select set_config('request.jwt.claims', :'seller', false);
set role authenticated;
do $$ begin
  perform public.web_vitals_metrics(30);
  raise exception 'seller read web_vitals_metrics';
exception when insufficient_privilege then null;
end $$;
reset role;
select set_config('request.jwt.claims', '', false);

-- Retention: record_web_vital prunes rows older than 400 days.
insert into public.web_vitals_daily (day, route, release, renderer, metric, samples, buckets)
values (current_date - 500, '/', 'old', 'react-dom', 'lcp', 1, array_fill(0, array[17]));
set role anon;
select public.record_web_vital('lcp', 100, '/', 'abc1234', 'react-dom');
reset role;
do $$
begin
  assert (select count(*) from public.web_vitals_daily where release = 'old') = 0, 'old rows are pruned on the write path';
end $$;

\o
\echo 'web-vitals: all checks passed'
