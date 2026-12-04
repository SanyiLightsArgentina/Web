-- A database as it was before price_per and the pack fields: unit and pack were text.
-- Applied before the migration, so the test can check how the old rows were moved.
create table public.price_list_items (
  id bigint generated always as identity primary key,
  sort integer not null default 0,
  sector text not null check (length(btrim(sector)) between 1 and 60),
  family text not null check (length(btrim(family)) between 1 and 60),
  name text not null check (length(btrim(name)) between 1 and 160),
  model text not null default '' check (length(model) <= 80),
  price numeric(12,2) check (price is null or price >= 0),
  unit text not null default '' check (length(unit) <= 60),
  pack text not null default '' check (length(pack) <= 80),
  is_new boolean not null default false,
  image text not null default '' check (image = '' or image ~ '^(https://|/)'),
  updated_at timestamptz not null default now()
);
insert into public.price_list_items (sector, family, name, model, unit, pack) values
  ('Legacy', 'L', 'Suelto', 'L-0', '', ''),
  ('Legacy', 'L', 'Por case', 'L-1', 'por flight case de 2 u.', 'Flight case · 2 u.'),
  ('Legacy', 'L', 'Por unidad', 'L-2', 'por unidad', 'Caja · 4 u.'),
  ('Legacy', 'L', 'Piso', 'L-3', 'por flight case de 8 u.', 'Flight case · 8 u. · 2 m²'),
  ('Legacy', 'L', 'Kit', 'L-4', 'por kit', ''),
  ('Legacy', 'L', 'Sin precio por', 'L-5', '', 'Flight case · 1 u.');
