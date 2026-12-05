-- Index for the price_list_links panel read, from tracing src/lib/price-list.ts.
-- The existing created_by index still serves the seller daily-limit count; this one serves
-- the admin list, which orders every link by created_at.
-- Kept in its own migration so its lock cannot cycle with the site_events build.
create index price_list_links_created_at on public.price_list_links (created_at desc);
