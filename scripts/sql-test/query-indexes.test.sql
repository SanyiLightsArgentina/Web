-- The access paths the metrics and panel reads depend on. Run by scripts/sql-test/run.sh
-- after the stub and every migration in supabase/migrations.
\set ON_ERROR_STOP 1
\o /dev/null

do $$
declare
  wanted record;
  actual text;
  valid boolean;
begin
  -- Full definitions, so a renamed index with the wrong columns or predicate cannot pass.
  for wanted in
    select * from (values
      ('site_events_kind_created_at',
        'CREATE INDEX site_events_kind_created_at ON public.site_events USING btree (kind, created_at)'),
      ('site_events_link_id_created_at',
        'CREATE INDEX site_events_link_id_created_at ON public.site_events USING btree (link_id, created_at) WHERE (link_id IS NOT NULL)'),
      ('price_list_links_created_at',
        'CREATE INDEX price_list_links_created_at ON public.price_list_links USING btree (created_at DESC)')
    ) as definitions(name, definition)
  loop
    actual := pg_get_indexdef(to_regclass('public.' || wanted.name));
    if actual is distinct from wanted.definition then
      raise exception 'unexpected definition for %: %', wanted.name, actual;
    end if;
    select indisvalid and indisready into valid
    from pg_index where indexrelid = to_regclass('public.' || wanted.name);
    if valid is not true then
      raise exception 'index % is not valid and ready', wanted.name;
    end if;
  end loop;
end $$;

\o
\echo 'query-indexes: all checks passed'
