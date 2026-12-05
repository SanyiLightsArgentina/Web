-- Indexes for the site_events reads that grow with traffic, from tracing every query in
-- src/lib and the functions in 20261204120000_baseline.sql against production.
-- One migration per table, so these locks cannot cycle with the price_list_links migration
-- through the ON DELETE SET NULL foreign key.

-- site_metrics runs one aggregate per kind over the period (pages, channels, searches,
-- products, price items). Equality on kind, then the range on created_at.
create index site_events_kind_created_at on public.site_events (kind, created_at);

-- price_list_link_metrics filters each link inside the period, and deleting a link runs the
-- ON DELETE SET NULL foreign key over its events. Most events are site traffic without a
-- link, so the partial index stays small.
create index site_events_link_id_created_at on public.site_events (link_id, created_at)
  where link_id is not null;
