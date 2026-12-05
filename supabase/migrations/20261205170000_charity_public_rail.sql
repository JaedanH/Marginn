-- Public live rail: opted-in shops can show priced items to visitors.
-- Visitors never receive online value, the send-online flag, Gift Aid, or donor references.
-- This file is not applied by the app.

alter table public.charity_shops
  add column if not exists public_listing boolean not null default false,
  add column if not exists address text,
  add column if not exists postcode text,
  add column if not exists opening_hours text,
  add column if not exists listing_max_age_days integer not null default 14;

alter table public.charity_shops
  drop constraint if exists charity_shops_listing_age_check;

alter table public.charity_shops
  add constraint charity_shops_listing_age_check
  check (listing_max_age_days between 1 and 60);

comment on column public.charity_shops.public_listing is
  'When false (the default), nothing from this shop is readable on the public rail.';

comment on column public.charity_shops.listing_max_age_days is
  'Items older than this many days drop off the public rail. Default 14, matching the two-week rail price.';

alter table public.charity_priced_items
  add column if not exists size_label text not null default '',
  add column if not exists hidden_from_public boolean not null default false,
  add column if not exists sold_at timestamptz;

comment on column public.charity_priced_items.hidden_from_public is
  'Shop staff can keep a priced item off the public rail without deleting it.';

comment on column public.charity_priced_items.sold_at is
  'Set when the shop marks the piece sold. Public browse hides it immediately.';

create index if not exists charity_priced_items_public_created_idx
  on public.charity_priced_items (created_at desc)
  where sold_at is null and hidden_from_public = false;

create index if not exists charity_shops_public_listing_idx
  on public.charity_shops (id)
  where public_listing = true;

-- ── reseller saved searches (alerts are stored only; nothing is sent) ───────

create table if not exists public.reseller_saved_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  label text not null default 'Saved search',
  town text,
  postcode text,
  category text,
  brand text,
  size_label text,
  min_price_gbp numeric(8, 2),
  max_price_gbp numeric(8, 2),
  alerts_requested boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  constraint reseller_saved_searches_label_len check (char_length(trim(label)) between 1 and 80),
  constraint reseller_saved_searches_prices check (
    (min_price_gbp is null or min_price_gbp >= 0)
    and (max_price_gbp is null or max_price_gbp >= 0)
  )
);

comment on table public.reseller_saved_searches is
  'Reseller filters saved against an account. alerts_requested does not send email or push. Reseller Pro is not a billed plan.';

alter table public.reseller_saved_searches enable row level security;

revoke all on table public.reseller_saved_searches from public, anon;
grant select, insert, update, delete on table public.reseller_saved_searches to authenticated;
grant all on table public.reseller_saved_searches to service_role;

drop policy if exists reseller_saved_searches_select on public.reseller_saved_searches;
create policy reseller_saved_searches_select
  on public.reseller_saved_searches
  for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists reseller_saved_searches_insert on public.reseller_saved_searches;
create policy reseller_saved_searches_insert
  on public.reseller_saved_searches
  for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists reseller_saved_searches_update on public.reseller_saved_searches;
create policy reseller_saved_searches_update
  on public.reseller_saved_searches
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists reseller_saved_searches_delete on public.reseller_saved_searches;
create policy reseller_saved_searches_delete
  on public.reseller_saved_searches
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- ── public read: safe columns only ───────────────────────────────────────────

create or replace function public.charity_browse_items(
  p_town text default null,
  p_postcode text default null,
  p_category text default null,
  p_size text default null,
  p_brand text default null,
  p_min_price numeric default null,
  p_max_price numeric default null,
  p_id uuid default null,
  p_limit integer default 60
)
returns table (
  id uuid,
  shop_id uuid,
  shop_name text,
  town text,
  postcode text,
  address text,
  opening_hours text,
  category text,
  brand text,
  style text,
  size_label text,
  condition text,
  rail_price_gbp numeric,
  created_at timestamptz,
  image_url text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  town_q text := replace(replace(trim(coalesce(p_town, '')), '%', ''), '_', '');
  postcode_q text := lower(replace(replace(trim(coalesce(p_postcode, '')), '%', ''), ' ', ''));
  brand_q text := replace(replace(trim(coalesce(p_brand, '')), '%', ''), '_', '');
  size_q text := replace(replace(trim(coalesce(p_size, '')), '%', ''), '_', '');
  category_q text := trim(coalesce(p_category, ''));
  lim integer := greatest(1, least(coalesce(p_limit, 60), 100));
begin
  return query
  select
    i.id,
    s.id,
    s.name,
    s.town,
    s.postcode,
    s.address,
    s.opening_hours,
    i.category,
    i.brand,
    i.style,
    i.size_label,
    i.condition,
    i.suggested_price_gbp,
    i.created_at,
    case when i.image_url like 'http%' then i.image_url else null end
  from public.charity_priced_items i
  join public.charity_shops s on s.id = i.shop_id
  where s.public_listing = true
    and i.hidden_from_public = false
    and i.sold_at is null
    and i.price_source = 'shop_band'
    and i.suggested_price_gbp is not null
    and i.created_at >= timezone('utc', now()) - make_interval(days => s.listing_max_age_days)
    and (p_id is null or i.id = p_id)
    and (town_q = '' or s.town ilike '%' || town_q || '%')
    and (
      postcode_q = ''
      or lower(replace(coalesce(s.postcode, ''), ' ', '')) like postcode_q || '%'
    )
    and (category_q = '' or i.category = category_q)
    and (brand_q = '' or i.brand ilike '%' || brand_q || '%')
    and (size_q = '' or i.size_label ilike '%' || size_q || '%')
    and (p_min_price is null or i.suggested_price_gbp >= p_min_price)
    and (p_max_price is null or i.suggested_price_gbp <= p_max_price)
  order by i.created_at desc
  limit lim;
end;
$$;

comment on function public.charity_browse_items(text, text, text, text, text, numeric, numeric, uuid, integer) is
  'Public rail. Opted-in shops only, not hidden, not sold, inside the shop age window. Does not return online value, send-online, Gift Aid, or donor reference.';

revoke all on function public.charity_browse_items(text, text, text, text, text, numeric, numeric, uuid, integer) from public;
grant execute on function public.charity_browse_items(text, text, text, text, text, numeric, numeric, uuid, integer) to anon, authenticated;
