-- Listing workflow: QC drafts, selling-strategy presets, internal tracking,
-- and per-marketplace export status.
--
-- NOT applied to the live project by the app or by this change.
-- Run it yourself in Supabase after the charity shop migrations.
-- Official marketplace APIs only. This schema does not store scraped listings.

-- ── selling strategies ───────────────────────────────────────────────────────

create table if not exists public.charity_selling_strategies (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.charity_organisations (id) on delete cascade,
  name text not null,
  kind text not null,
  reprice_every_days integer,
  relist_every_days integer,
  price_step_pct numeric(4, 1),
  notes text not null default '',
  builtin boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint charity_selling_strategies_name_len check (char_length(trim(name)) between 2 and 80),
  constraint charity_selling_strategies_kind_check check (kind in ('bin_gtc', 'reprice_relist', 'custom')),
  constraint charity_selling_strategies_cadence_check check (
    (
      kind = 'bin_gtc'
      and reprice_every_days is null
      and relist_every_days is null
      and price_step_pct is null
    )
    or (
      kind = 'reprice_relist'
      and reprice_every_days between 1 and 90
      and relist_every_days between 1 and 90
      and price_step_pct between 1 and 50
    )
    or (
      kind = 'custom'
      and char_length(trim(notes)) >= 2
    )
  )
);

comment on table public.charity_selling_strategies is
  'Reusable selling plans a shop assigns before QC approval. The cadence is recorded on the listing. Marginn does not relist through an unofficial API.';

create index if not exists charity_selling_strategies_org_idx
  on public.charity_selling_strategies (organisation_id, created_at);

create unique index if not exists charity_selling_strategies_builtin_kind_uidx
  on public.charity_selling_strategies (organisation_id, kind)
  where builtin;

-- ── workflow listings ────────────────────────────────────────────────────────

create table if not exists public.charity_workflow_listings (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.charity_organisations (id) on delete cascade,
  shop_id uuid not null references public.charity_shops (id) on delete cascade,
  priced_item_id uuid references public.charity_priced_items (id) on delete set null,
  title text not null,
  description text not null default '',
  price_gbp numeric(8, 2) not null,
  photo_urls text[] not null default '{}',
  workflow_status text not null default 'qc',
  cost_gbp numeric(8, 2),
  source text not null default '',
  shelf_location text not null default '',
  batch text not null default '',
  sku text not null default '',
  gift_aid_eligible boolean not null default false,
  gift_aid_reference text not null default '',
  shop_code text not null default '',
  strategy_id uuid references public.charity_selling_strategies (id) on delete set null,
  marketplace_specifics jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users (id) on delete set null,
  created_by_name text not null default '',
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint charity_workflow_listings_title_len check (char_length(trim(title)) >= 2),
  constraint charity_workflow_listings_price_check check (price_gbp > 0 and price_gbp <= 5000),
  constraint charity_workflow_listings_status_check check (
    workflow_status in ('qc', 'active', 'sold', 'withdrawn')
  ),
  constraint charity_workflow_listings_cost_check check (
    cost_gbp is null or (cost_gbp >= 0 and cost_gbp <= 5000)
  ),
  constraint charity_workflow_listings_text_len check (
    char_length(source) <= 80
    and char_length(shelf_location) <= 80
    and char_length(batch) <= 64
    and char_length(sku) <= 64
    and char_length(gift_aid_reference) <= 80
    and char_length(shop_code) <= 32
    and char_length(created_by_name) <= 80
    and char_length(description) <= 4000
  ),
  constraint charity_workflow_listings_sku_check check (
    sku = '' or sku ~ '^[A-Za-z0-9._-]+$'
  ),
  constraint charity_workflow_listings_shop_code_check check (
    shop_code = '' or shop_code ~ '^[A-Za-z0-9-]+$'
  ),
  constraint charity_workflow_listings_gift_aid_check check (
    gift_aid_eligible = false or char_length(trim(gift_aid_reference)) > 0
  )
);

comment on table public.charity_workflow_listings is
  'Shop listing drafts through QC, then active or sold. Internal fields (cost, source, shelf, Gift Aid, shop code) are for the shop, not the public rail.';

comment on column public.charity_workflow_listings.gift_aid_eligible is
  'Shop flag that this donation is Gift Aid eligible. The reference is the shop''s own code. This is not an HMRC submission.';

comment on column public.charity_workflow_listings.workflow_status is
  'qc = awaiting approval. active = approved. sold and withdrawn are later stock states.';

create index if not exists charity_workflow_listings_shop_created_idx
  on public.charity_workflow_listings (shop_id, created_at desc);

create index if not exists charity_workflow_listings_qc_idx
  on public.charity_workflow_listings (shop_id, created_at)
  where workflow_status = 'qc';

create index if not exists charity_workflow_listings_org_idx
  on public.charity_workflow_listings (organisation_id);

create index if not exists charity_workflow_listings_strategy_idx
  on public.charity_workflow_listings (strategy_id)
  where strategy_id is not null;

create index if not exists charity_workflow_listings_priced_item_idx
  on public.charity_workflow_listings (priced_item_id)
  where priced_item_id is not null;

create index if not exists charity_workflow_listings_created_by_idx
  on public.charity_workflow_listings (created_by)
  where created_by is not null;

-- ── per-marketplace export queue ─────────────────────────────────────────────

create table if not exists public.charity_listing_exports (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.charity_workflow_listings (id) on delete cascade,
  marketplace text not null,
  status text not null,
  failure_reason text,
  external_id text,
  updated_at timestamptz not null default timezone('utc', now()),
  constraint charity_listing_exports_marketplace_check check (
    marketplace in ('ebay', 'vinted', 'depop', 'etsy', 'facebook')
  ),
  constraint charity_listing_exports_status_check check (
    status in ('pending', 'exported', 'failed', 'not_connected')
  ),
  constraint charity_listing_exports_reason_check check (
    (
      status in ('pending', 'exported')
      and failure_reason is null
    )
    or (
      status in ('failed', 'not_connected')
      and failure_reason is not null
      and char_length(trim(failure_reason)) > 0
    )
  ),
  constraint charity_listing_exports_unique unique (listing_id, marketplace)
);

comment on table public.charity_listing_exports is
  'One row per target marketplace. eBay uses the official Sell API. Other marketplaces stay not_connected until an official API is connected. Nothing here is scraped.';

create index if not exists charity_listing_exports_listing_idx
  on public.charity_listing_exports (listing_id);

create index if not exists charity_listing_exports_attention_idx
  on public.charity_listing_exports (listing_id)
  where status in ('failed', 'not_connected');

-- ── grants (Data API does not expose new public tables without them) ────────

alter table public.charity_selling_strategies enable row level security;
alter table public.charity_workflow_listings enable row level security;
alter table public.charity_listing_exports enable row level security;

revoke all on table public.charity_selling_strategies from public, anon;
revoke all on table public.charity_workflow_listings from public, anon;
revoke all on table public.charity_listing_exports from public, anon;

grant select, insert, update, delete on table public.charity_selling_strategies to authenticated;
grant select, insert, update on table public.charity_workflow_listings to authenticated;
grant select, insert, update, delete on table public.charity_listing_exports to authenticated;

grant all on table public.charity_selling_strategies to service_role;
grant all on table public.charity_workflow_listings to service_role;
grant all on table public.charity_listing_exports to service_role;

-- ── policies ─────────────────────────────────────────────────────────────────

drop policy if exists charity_selling_strategies_select on public.charity_selling_strategies;
create policy charity_selling_strategies_select
  on public.charity_selling_strategies
  for select
  to authenticated
  using ((select private.charity_is_org_member(organisation_id)));

drop policy if exists charity_selling_strategies_insert on public.charity_selling_strategies;
create policy charity_selling_strategies_insert
  on public.charity_selling_strategies
  for insert
  to authenticated
  with check ((select private.charity_is_org_member(organisation_id)));

drop policy if exists charity_selling_strategies_update on public.charity_selling_strategies;
create policy charity_selling_strategies_update
  on public.charity_selling_strategies
  for update
  to authenticated
  using ((select private.charity_is_org_member(organisation_id)))
  with check ((select private.charity_is_org_member(organisation_id)));

drop policy if exists charity_selling_strategies_delete on public.charity_selling_strategies;
create policy charity_selling_strategies_delete
  on public.charity_selling_strategies
  for delete
  to authenticated
  using (
    builtin = false
    and (select private.charity_is_org_member(organisation_id))
  );

drop policy if exists charity_workflow_listings_select on public.charity_workflow_listings;
create policy charity_workflow_listings_select
  on public.charity_workflow_listings
  for select
  to authenticated
  using ((select private.charity_can_access_shop(shop_id)));

drop policy if exists charity_workflow_listings_insert on public.charity_workflow_listings;
create policy charity_workflow_listings_insert
  on public.charity_workflow_listings
  for insert
  to authenticated
  with check (
    (select private.charity_can_access_shop(shop_id))
    and organisation_id = (
      select s.organisation_id from public.charity_shops s where s.id = shop_id
    )
  );

drop policy if exists charity_workflow_listings_update on public.charity_workflow_listings;
create policy charity_workflow_listings_update
  on public.charity_workflow_listings
  for update
  to authenticated
  using ((select private.charity_can_access_shop(shop_id)))
  with check (
    (select private.charity_can_access_shop(shop_id))
    and organisation_id = (
      select s.organisation_id from public.charity_shops s where s.id = shop_id
    )
  );

drop policy if exists charity_listing_exports_select on public.charity_listing_exports;
create policy charity_listing_exports_select
  on public.charity_listing_exports
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.charity_workflow_listings l
      where l.id = listing_id
        and (select private.charity_can_access_shop(l.shop_id))
    )
  );

drop policy if exists charity_listing_exports_insert on public.charity_listing_exports;
create policy charity_listing_exports_insert
  on public.charity_listing_exports
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.charity_workflow_listings l
      where l.id = listing_id
        and (select private.charity_can_access_shop(l.shop_id))
    )
  );

drop policy if exists charity_listing_exports_update on public.charity_listing_exports;
create policy charity_listing_exports_update
  on public.charity_listing_exports
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.charity_workflow_listings l
      where l.id = listing_id
        and (select private.charity_can_access_shop(l.shop_id))
    )
  )
  with check (
    exists (
      select 1
      from public.charity_workflow_listings l
      where l.id = listing_id
        and (select private.charity_can_access_shop(l.shop_id))
    )
  );

drop policy if exists charity_listing_exports_delete on public.charity_listing_exports;
create policy charity_listing_exports_delete
  on public.charity_listing_exports
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.charity_workflow_listings l
      where l.id = listing_id
        and (select private.charity_can_access_shop(l.shop_id))
    )
  );
