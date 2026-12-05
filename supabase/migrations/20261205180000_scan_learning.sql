-- Staff corrections and sale outcomes, plus per-shop rail ratio.
-- Not applied to the live project by this change.

alter table public.charity_shops
  add column if not exists rail_ratio numeric(4, 2) not null default 0.40,
  add column if not exists send_online_threshold_gbp numeric(8, 2) not null default 10;

alter table public.charity_shops
  drop constraint if exists charity_shops_rail_ratio_check;

alter table public.charity_shops
  add constraint charity_shops_rail_ratio_check
  check (rail_ratio >= 0.15 and rail_ratio <= 0.85);

comment on column public.charity_shops.rail_ratio is
  'Rail price = round(online figure × rail_ratio), aimed at a sale in about 14 days.';

comment on column public.charity_shops.send_online_threshold_gbp is
  'Send online when the online figure is at least this many pounds. Default 10.';

alter table public.charity_priced_items
  add column if not exists colour text not null default '',
  add column if not exists material text not null default '',
  add column if not exists id_engine text not null default '';

create table if not exists public.charity_scan_corrections (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.charity_shops (id) on delete cascade,
  item_id uuid references public.charity_priced_items (id) on delete set null,
  corrected_by uuid references auth.users (id) on delete set null,
  field_name text not null,
  suggested_value text,
  confirmed_value text,
  engine text,
  confidence numeric(4, 3),
  created_at timestamptz not null default timezone('utc', now()),
  constraint charity_scan_corrections_field_check check (
    field_name in ('category', 'brand', 'colour', 'material', 'size', 'condition', 'style', 'rail_price')
  )
);

comment on table public.charity_scan_corrections is
  'What the engine suggested and what staff confirmed. Not visible on the public rail.';

create table if not exists public.charity_item_outcomes (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.charity_shops (id) on delete cascade,
  item_id uuid references public.charity_priced_items (id) on delete set null,
  recorded_by uuid references auth.users (id) on delete set null,
  outcome text not null,
  sale_price_gbp numeric(8, 2),
  created_at timestamptz not null default timezone('utc', now()),
  constraint charity_item_outcomes_kind_check check (
    outcome in ('sold_fast', 'sold', 'reduced', 'unsold')
  )
);

comment on table public.charity_item_outcomes is
  'Sold, reduced, or still unsold. Used only to suggest a new rail ratio. Not a trained model.';

create index if not exists charity_item_outcomes_shop_idx
  on public.charity_item_outcomes (shop_id, created_at desc);

alter table public.charity_scan_corrections enable row level security;
alter table public.charity_item_outcomes enable row level security;

revoke all on table public.charity_scan_corrections from public, anon;
revoke all on table public.charity_item_outcomes from public, anon;
grant select, insert on table public.charity_scan_corrections to authenticated;
grant select, insert on table public.charity_item_outcomes to authenticated;
grant all on table public.charity_scan_corrections to service_role;
grant all on table public.charity_item_outcomes to service_role;

drop policy if exists charity_scan_corrections_select on public.charity_scan_corrections;
create policy charity_scan_corrections_select
  on public.charity_scan_corrections
  for select to authenticated
  using (private.charity_can_access_shop(shop_id));

drop policy if exists charity_scan_corrections_insert on public.charity_scan_corrections;
create policy charity_scan_corrections_insert
  on public.charity_scan_corrections
  for insert to authenticated
  with check (
    corrected_by = (select auth.uid())
    and private.charity_can_access_shop(shop_id)
  );

drop policy if exists charity_item_outcomes_select on public.charity_item_outcomes;
create policy charity_item_outcomes_select
  on public.charity_item_outcomes
  for select to authenticated
  using (private.charity_can_access_shop(shop_id));

drop policy if exists charity_item_outcomes_insert on public.charity_item_outcomes;
create policy charity_item_outcomes_insert
  on public.charity_item_outcomes
  for insert to authenticated
  with check (
    recorded_by = (select auth.uid())
    and private.charity_can_access_shop(shop_id)
  );
