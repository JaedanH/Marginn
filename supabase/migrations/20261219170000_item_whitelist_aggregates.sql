-- Rebuild item_whitelist as one aggregate row per brand × item_type × source.
-- Idempotent. Does not run against the live project by itself.
-- Apply this file yourself in Supabase after 20260601120000_item_whitelist.sql.
--
-- Sources:
--   ebay       official Browse API active asking prices
--   ebay_sold  Marketplace Insights sold history (only when the Edge flag is on)
--   marginn    Marginn's own sold / recorded sale prices
--
-- listing_id / listing_title / price stay populated so older readers that
-- still look at `price` see the median. New readers should use median_price,
-- p25, p75, sample_size, source, and updated_at.

alter table public.item_whitelist
  add column if not exists source text,
  add column if not exists sample_size integer,
  add column if not exists median_price numeric,
  add column if not exists p25 numeric,
  add column if not exists p75 numeric,
  add column if not exists trimmed_mean numeric,
  add column if not exists updated_at timestamptz not null default now();

comment on column public.item_whitelist.source is
  'ebay = Browse API active asking prices. ebay_sold = Marketplace Insights (opt-in). marginn = first-party sold data.';

comment on column public.item_whitelist.sample_size is
  'Number of prices used for the aggregate.';

comment on column public.item_whitelist.median_price is
  'Median GBP price for this brand, item type, and source.';

comment on column public.item_whitelist.p25 is
  '25th percentile GBP.';

comment on column public.item_whitelist.p75 is
  '75th percentile GBP.';

comment on column public.item_whitelist.trimmed_mean is
  'Mean after dropping 10% of prices from each tail.';

comment on column public.item_whitelist.updated_at is
  'When build-whitelist last upserted this aggregate.';

-- Backfill source from the old platform column before uniqueness changes.
update public.item_whitelist
set source = case
  when platform in ('ebay', 'vinted', 'depop', 'marginn', 'ebay_sold') then platform
  else 'ebay'
end
where source is null;

-- Listing-level scrape rows cannot share the new unique key. Drop them;
-- the next build-whitelist run writes fresh aggregates.
delete from public.item_whitelist
where sample_size is null
   or median_price is null
   or source in ('vinted', 'depop');

alter table public.item_whitelist
  drop constraint if exists item_whitelist_platform_listing_id_key;

alter table public.item_whitelist
  drop constraint if exists item_whitelist_platform_check;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'item_whitelist_platform_check'
      and conrelid = 'public.item_whitelist'::regclass
  ) then
    alter table public.item_whitelist
      add constraint item_whitelist_platform_check
      check (platform in ('ebay', 'marginn', 'ebay_sold'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'item_whitelist_source_check'
      and conrelid = 'public.item_whitelist'::regclass
  ) then
    alter table public.item_whitelist
      add constraint item_whitelist_source_check
      check (source in ('ebay', 'ebay_sold', 'marginn'));
  end if;
end $$;

alter table public.item_whitelist
  alter column source set default 'ebay';

update public.item_whitelist set source = 'ebay' where source is null;

alter table public.item_whitelist
  alter column source set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'item_whitelist_sample_size_check'
      and conrelid = 'public.item_whitelist'::regclass
  ) then
    alter table public.item_whitelist
      add constraint item_whitelist_sample_size_check
      check (sample_size is null or sample_size > 0);
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'item_whitelist_brand_item_type_source_key'
      and conrelid = 'public.item_whitelist'::regclass
  ) then
    alter table public.item_whitelist
      add constraint item_whitelist_brand_item_type_source_key
      unique (brand, item_type, source);
  end if;
end $$;

create index if not exists item_whitelist_brand_item_source_idx
  on public.item_whitelist (brand, item_type, source);

create index if not exists item_whitelist_updated_at_idx
  on public.item_whitelist (updated_at desc);

comment on table public.item_whitelist is
  'Price whitelist aggregates per brand, item type, and source. Upserted by build-whitelist. Not a scrape dump.';

comment on column public.item_whitelist.listing_id is
  'Stable synthetic id source:brand:item_type for the aggregate row.';

comment on column public.item_whitelist.date_sold is
  'Unused for aggregates. Kept so older listing-shaped readers do not break.';

comment on column public.item_whitelist.price is
  'Median GBP, mirrored from median_price for older readers.';
