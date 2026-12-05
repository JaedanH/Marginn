-- Reserve-and-collect, alert preferences, donor opt-in.
-- Not applied to the live database by this change.
-- Expired holds are released by charity_release_expired_reservations(), intended for pg_cron.

alter table public.charity_shops
  add column if not exists deposit_flat_gbp numeric(8, 2) not null default 2,
  add column if not exists hold_hours integer not null default 24,
  add column if not exists noshow_keeps_deposit boolean not null default false,
  add column if not exists donor_messages_enabled boolean not null default false,
  add column if not exists donor_message_template text not null default
    'Your {item} sold for £{price}. Gift Aid, if this donation is eligible, is 25p per £1. This is not an HMRC submission.';

alter table public.charity_shops
  drop constraint if exists charity_shops_hold_hours_check;
alter table public.charity_shops
  add constraint charity_shops_hold_hours_check check (hold_hours between 1 and 72);

comment on column public.charity_shops.noshow_keeps_deposit is
  'If true, a no-show deposit stays with the shop. If false, the intended rule is to release it. Neither path moves money until Stripe Connect is set up.';

alter table public.reseller_saved_searches
  add column if not exists max_price_gbp numeric(8, 2),
  add column if not exists radius_miles integer,
  add column if not exists unsubscribed_at timestamptz;

comment on column public.reseller_saved_searches.radius_miles is
  'Stored for a future geocode. Matching today uses town and postcode only. Miles are not invented.';

create table if not exists public.charity_reservations (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.charity_priced_items (id) on delete cascade,
  shop_id uuid not null references public.charity_shops (id) on delete cascade,
  reseller_user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'held',
  deposit_gbp numeric(8, 2) not null,
  deposit_status text not null default 'not_charged',
  collection_code text not null,
  reserved_until timestamptz not null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint charity_reservations_status_check check (status in ('held', 'collected', 'released', 'expired')),
  constraint charity_reservations_deposit_status_check check (deposit_status in ('not_charged', 'test_authorised'))
);

comment on table public.charity_reservations is
  'A hold on a rail item. deposit_status not_charged means no card was taken. test_authorised is a Stripe test PaymentIntent only.';

create index if not exists charity_reservations_item_held_idx
  on public.charity_reservations (item_id)
  where status = 'held';

create table if not exists public.charity_donor_consents (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.charity_shops (id) on delete cascade,
  item_id uuid references public.charity_priced_items (id) on delete set null,
  donor_reference text not null,
  opted_in boolean not null,
  created_at timestamptz not null default timezone('utc', now())
);

comment on table public.charity_donor_consents is
  'Explicit opt-in to one sale message. Not an HMRC retail Gift Aid record.';

create table if not exists public.charity_alert_sends (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now())
);

alter table public.charity_reservations enable row level security;
alter table public.charity_donor_consents enable row level security;
alter table public.charity_alert_sends enable row level security;

revoke all on table public.charity_reservations from public, anon;
revoke all on table public.charity_donor_consents from public, anon;
revoke all on table public.charity_alert_sends from public, anon;
grant select on table public.charity_reservations to authenticated;
grant select, insert on table public.charity_donor_consents to authenticated;
grant select, insert on table public.charity_alert_sends to authenticated;
grant all on table public.charity_reservations to service_role;
grant all on table public.charity_donor_consents to service_role;
grant all on table public.charity_alert_sends to service_role;

drop policy if exists charity_reservations_select on public.charity_reservations;
create policy charity_reservations_select
  on public.charity_reservations
  for select to authenticated
  using (
    reseller_user_id = (select auth.uid())
    or private.charity_can_access_shop(shop_id)
  );

drop policy if exists charity_donor_consents_select on public.charity_donor_consents;
create policy charity_donor_consents_select
  on public.charity_donor_consents
  for select to authenticated
  using (private.charity_can_access_shop(shop_id));

drop policy if exists charity_donor_consents_insert on public.charity_donor_consents;
create policy charity_donor_consents_insert
  on public.charity_donor_consents
  for insert to authenticated
  with check (private.charity_can_access_shop(shop_id));

drop policy if exists charity_alert_sends_own on public.charity_alert_sends;
create policy charity_alert_sends_own
  on public.charity_alert_sends
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Holds are created by this function so a visitor cannot write another person's row
-- or see the collection code of someone else's hold.
create or replace function public.charity_reserve_item(p_item uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  shop uuid;
  rail numeric;
  deposit numeric;
  hours integer;
  until_at timestamptz;
  new_id uuid;
  code text;
begin
  if uid is null then
    raise exception 'sign in to reserve';
  end if;
  select i.shop_id, i.suggested_price_gbp, s.deposit_flat_gbp, s.hold_hours
    into shop, rail, deposit, hours
  from public.charity_priced_items i
  join public.charity_shops s on s.id = i.shop_id
  where i.id = p_item
    and s.public_listing = true
    and i.hidden_from_public = false
    and i.sold_at is null
    and i.suggested_price_gbp is not null;
  if shop is null then
    raise exception 'item is not on the public rail';
  end if;
  if exists (
    select 1 from public.charity_reservations r
    where r.item_id = p_item and r.status = 'held' and r.reserved_until > timezone('utc', now())
  ) then
    raise exception 'already reserved';
  end if;
  until_at := timezone('utc', now()) + make_interval(hours => hours);
  code := lpad((floor(random() * 900000) + 100000)::int::text, 6, '0');
  insert into public.charity_reservations (
    item_id, shop_id, reseller_user_id, deposit_gbp, deposit_status, collection_code, reserved_until
  ) values (
    p_item, shop, uid, deposit, 'not_charged', code, until_at
  ) returning id into new_id;
  return jsonb_build_object(
    'id', new_id,
    'collection_code', code,
    'reserved_until', until_at,
    'deposit_gbp', deposit,
    'deposit_status', 'not_charged',
    'rail_price_gbp', rail
  );
end;
$$;

create or replace function public.charity_collect_reservation(p_id uuid, p_code text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  shop uuid;
begin
  select shop_id into shop from public.charity_reservations where id = p_id and status = 'held';
  if shop is null or not private.charity_can_access_shop(shop) then
    return false;
  end if;
  update public.charity_reservations
  set status = 'collected'
  where id = p_id and status = 'held' and collection_code = trim(p_code);
  return found;
end;
$$;

create or replace function public.charity_release_expired_reservations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  update public.charity_reservations
  set status = 'expired'
  where status = 'held' and reserved_until <= timezone('utc', now());
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.charity_reserve_item(uuid) from public;
revoke all on function public.charity_collect_reservation(uuid, text) from public;
revoke all on function public.charity_release_expired_reservations() from public;
grant execute on function public.charity_reserve_item(uuid) to authenticated;
grant execute on function public.charity_collect_reservation(uuid, text) to authenticated;
grant execute on function public.charity_release_expired_reservations() to service_role;

-- Replace the public browse function so a live hold is visible, without the collection code.
-- Return type gains `reserved`, so the previous function must be dropped first.
drop function if exists public.charity_browse_items(text, text, text, text, text, numeric, numeric, uuid, integer);

create function public.charity_browse_items(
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
  image_url text,
  reserved boolean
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
    case when i.image_url like 'http%' then i.image_url else null end,
    exists (
      select 1 from public.charity_reservations r
      where r.item_id = i.id and r.status = 'held' and r.reserved_until > timezone('utc', now())
    )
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

revoke all on function public.charity_browse_items(text, text, text, text, text, numeric, numeric, uuid, integer) from public;
grant execute on function public.charity_browse_items(text, text, text, text, text, numeric, numeric, uuid, integer) to anon, authenticated;

-- Area insights: counts only, and only when at least 5 distinct shops have outcomes.
create or replace function public.charity_area_insights()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case
    when (select count(distinct shop_id) from public.charity_item_outcomes) < 5 then
      jsonb_build_object('available', false, 'reason', 'fewer than 5 shops', 'shops', (select count(distinct shop_id) from public.charity_item_outcomes))
    else
      jsonb_build_object(
        'available', true,
        'shops', (select count(distinct shop_id) from public.charity_item_outcomes),
        'outcomes', (select count(*) from public.charity_item_outcomes)
      )
  end;
$$;

revoke all on function public.charity_area_insights() from public;
grant execute on function public.charity_area_insights() to authenticated;

comment on function public.charity_area_insights() is
  'Cross-charity counts only. Hidden until 5 shops have outcomes, so one charity cannot be identified. No prices, names, or brands.';
