-- Per-shop reserve-and-collect controls.
-- NOT applied to the live database by this change. Run it in the Supabase SQL editor
-- or via the CLI when Jae is ready. Do not treat the old £2 flat deposit or 24-hour
-- hold as a preset: the new columns are nullable until each shop saves them.
--
-- A non-refundable deposit around 40–50% of the price is unlikely to be defensible
-- under UK consumer law. hold_deposit_percent may be 0 (no deposit). The deposit is
-- a standalone hold for the grace window, not a part payment. The full rail price
-- stays due at collection. This migration does not charge a card. deposit_status
-- stays not_charged. Stripe remains test mode.

alter table public.charity_shops
  add column if not exists hold_deposit_percent numeric(5, 2),
  add column if not exists grace_window_hours integer,
  add column if not exists max_concurrent_reserves integer;

alter table public.charity_shops
  drop constraint if exists charity_shops_hold_deposit_percent_check;
alter table public.charity_shops
  add constraint charity_shops_hold_deposit_percent_check
  check (hold_deposit_percent is null or hold_deposit_percent between 0 and 100);

alter table public.charity_shops
  drop constraint if exists charity_shops_grace_window_hours_check;
alter table public.charity_shops
  add constraint charity_shops_grace_window_hours_check
  check (grace_window_hours is null or grace_window_hours between 0 and 168);

alter table public.charity_shops
  drop constraint if exists charity_shops_max_concurrent_reserves_check;
alter table public.charity_shops
  add constraint charity_shops_max_concurrent_reserves_check
  check (max_concurrent_reserves is null or max_concurrent_reserves between 0 and 500);

comment on column public.charity_shops.hold_deposit_percent is
  'Percent of the rail price kept as a standalone hold deposit if the buyer does not collect. 0 means no deposit. Not a part payment. Null until the shop sets it. No card is charged by this column.';

comment on column public.charity_shops.grace_window_hours is
  'Hours a reserve stays in the grace window, including 0. Null until the shop sets it. Not copied from hold_hours.';

comment on column public.charity_shops.max_concurrent_reserves is
  'How many items may sit in a grace window at once. Further online reserves are queued. 0 queues every new reserve. Null until the shop sets it.';

alter table public.charity_reservations
  add column if not exists balance_due_gbp numeric(8, 2),
  add column if not exists deposit_outcome text,
  add column if not exists pulled_at timestamptz;

alter table public.charity_reservations
  drop constraint if exists charity_reservations_status_check;
alter table public.charity_reservations
  add constraint charity_reservations_status_check
  check (status in (
    'queued',
    'reserved_grace',
    'held',
    'collected',
    'released',
    'expired',
    'sold_online_deposit_retained',
    'sold_in_store'
  ));

alter table public.charity_reservations
  drop constraint if exists charity_reservations_deposit_outcome_check;
alter table public.charity_reservations
  add constraint charity_reservations_deposit_outcome_check
  check (deposit_outcome is null or deposit_outcome in ('none', 'retained_test', 'refunded_test'));

comment on column public.charity_reservations.deposit_outcome is
  'Test-mode label only. retained_test means the shop would keep the hold deposit. refunded_test means a walk-in bought the item during the grace window. No card is charged; deposit_status stays not_charged.';

comment on column public.charity_reservations.balance_due_gbp is
  'Full rail price due at collection. The hold deposit is not subtracted.';

create index if not exists charity_reservations_grace_expiry_idx
  on public.charity_reservations (reserved_until)
  where status in ('held', 'reserved_grace');

create index if not exists charity_reservations_shop_queued_idx
  on public.charity_reservations (shop_id, created_at)
  where status = 'queued';

-- Expire grace-window holds when they are read, and promote the oldest queued reserve
-- into a free slot. A grace window of 0 is not a slot. deposit_status is not changed.
create or replace function public.charity_settle_reservations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  expired integer := 0;
  shop record;
  open_count integer;
  nxt uuid;
  until_at timestamptz;
begin
  update public.charity_reservations
  set status = 'sold_online_deposit_retained',
      deposit_outcome = case when deposit_gbp > 0 then 'retained_test' else 'none' end
  where status in ('held', 'reserved_grace')
    and reserved_until is not null
    and reserved_until <= timezone('utc', now());
  get diagnostics expired = row_count;

  for shop in
    select s.id, s.grace_window_hours, s.max_concurrent_reserves
    from public.charity_shops s
    where s.grace_window_hours is not null
      and s.grace_window_hours > 0
      and s.max_concurrent_reserves is not null
      and s.max_concurrent_reserves > 0
      and exists (
        select 1 from public.charity_reservations q
        where q.shop_id = s.id and q.status = 'queued'
      )
  loop
    select count(*) into open_count
    from public.charity_reservations r
    where r.shop_id = shop.id
      and r.status in ('held', 'reserved_grace')
      and r.reserved_until > timezone('utc', now());

    while open_count < shop.max_concurrent_reserves loop
      nxt := null;
      select q.id into nxt
      from public.charity_reservations q
      where q.shop_id = shop.id and q.status = 'queued'
      order by q.created_at
      limit 1;
      exit when nxt is null;
      until_at := timezone('utc', now()) + make_interval(hours => shop.grace_window_hours);
      update public.charity_reservations
      set status = 'reserved_grace',
          reserved_until = until_at
      where id = nxt and status = 'queued';
      open_count := open_count + 1;
    end loop;
  end loop;

  return expired;
end;
$$;

revoke all on function public.charity_settle_reservations() from public;
grant execute on function public.charity_settle_reservations() to authenticated, service_role;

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
  percent numeric;
  hours integer;
  cap integer;
  deposit numeric;
  open_count integer;
  until_at timestamptz;
  new_id uuid;
  code text;
  new_status text;
  outcome text;
begin
  if uid is null then
    raise exception 'sign in to reserve';
  end if;

  perform public.charity_settle_reservations();

  select i.shop_id, i.suggested_price_gbp, s.hold_deposit_percent, s.grace_window_hours, s.max_concurrent_reserves
    into shop, rail, percent, hours, cap
  from public.charity_priced_items i
  join public.charity_shops s on s.id = i.shop_id
  where i.id = p_item
    and s.public_listing = true
    and i.hidden_from_public = false
    and i.sold_at is null
    and i.suggested_price_gbp is not null
    and not exists (
      select 1 from public.charity_reservations done
      where done.item_id = i.id
        and done.status in ('sold_online_deposit_retained', 'sold_in_store', 'collected')
    );

  if shop is null then
    raise exception 'item is not on the public rail';
  end if;
  if percent is null or hours is null or cap is null then
    raise exception 'shop has not configured reserve settings';
  end if;

  if exists (
    select 1 from public.charity_reservations r
    where r.item_id = p_item
      and (
        r.status = 'queued'
        or (r.status in ('held', 'reserved_grace') and r.reserved_until > timezone('utc', now()))
      )
  ) then
    raise exception 'already reserved';
  end if;

  deposit := case when percent <= 0 then 0 else round(rail * percent / 100, 2) end;
  code := lpad((floor(random() * 900000) + 100000)::int::text, 6, '0');
  outcome := 'none';

  if hours = 0 then
    new_status := 'sold_online_deposit_retained';
    until_at := timezone('utc', now());
    outcome := case when deposit > 0 then 'retained_test' else 'none' end;
  else
    select count(*) into open_count
    from public.charity_reservations r
    where r.shop_id = shop
      and r.status in ('held', 'reserved_grace')
      and r.reserved_until > timezone('utc', now());
    if cap = 0 or open_count >= cap then
      new_status := 'queued';
      until_at := null;
    else
      new_status := 'reserved_grace';
      until_at := timezone('utc', now()) + make_interval(hours => hours);
    end if;
  end if;

  insert into public.charity_reservations (
    item_id, shop_id, reseller_user_id, status, deposit_gbp, deposit_status,
    deposit_outcome, collection_code, reserved_until, balance_due_gbp
  ) values (
    p_item, shop, uid, new_status, deposit, 'not_charged',
    outcome, code, until_at, rail
  ) returning id into new_id;

  return jsonb_build_object(
    'id', new_id,
    'collection_code', code,
    'reserved_until', until_at,
    'deposit_gbp', deposit,
    'deposit_percent', percent,
    'balance_due_gbp', rail,
    'deposit_status', 'not_charged',
    'deposit_outcome', outcome,
    'status', new_status,
    'rail_price_gbp', rail,
    'payment_label', 'Stripe test mode. No card was charged.'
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
  item uuid;
begin
  perform public.charity_settle_reservations();
  select shop_id, item_id into shop, item
  from public.charity_reservations
  where id = p_id and status in ('held', 'reserved_grace', 'sold_online_deposit_retained');
  if shop is null or not private.charity_can_access_shop(shop) then
    return false;
  end if;
  update public.charity_reservations
  set status = 'collected'
  where id = p_id
    and status in ('held', 'reserved_grace', 'sold_online_deposit_retained')
    and collection_code = trim(p_code);
  if not found then
    return false;
  end if;
  update public.charity_priced_items
  set sold_at = timezone('utc', now())
  where id = item and sold_at is null;
  return true;
end;
$$;

create or replace function public.charity_walk_in_sale(p_item uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  shop uuid;
  res_id uuid;
  deposit numeric;
begin
  perform public.charity_settle_reservations();
  select r.shop_id, r.id, r.deposit_gbp
    into shop, res_id, deposit
  from public.charity_reservations r
  where r.item_id = p_item
    and r.status in ('held', 'reserved_grace')
    and r.reserved_until > timezone('utc', now())
  order by r.created_at desc
  limit 1;
  if shop is null or not private.charity_can_access_shop(shop) then
    raise exception 'no grace-window hold for this shop';
  end if;
  update public.charity_reservations
  set status = 'sold_in_store',
      deposit_outcome = case when deposit > 0 then 'refunded_test' else 'none' end,
      deposit_status = 'not_charged'
  where id = res_id;
  update public.charity_priced_items
  set sold_at = timezone('utc', now())
  where id = p_item and sold_at is null;
  return jsonb_build_object(
    'status', 'sold_in_store',
    'deposit_status', 'not_charged',
    'deposit_outcome', case when deposit > 0 then 'refunded_test' else 'none' end,
    'payment_label', 'Stripe test mode. Walk-in sale. Hold deposit marked refunded. No card was charged.'
  );
end;
$$;

create or replace function public.charity_mark_reservation_pulled(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  shop uuid;
begin
  select shop_id into shop
  from public.charity_reservations
  where id = p_id and status in ('held', 'reserved_grace');
  if shop is null or not private.charity_can_access_shop(shop) then
    return false;
  end if;
  update public.charity_reservations
  set pulled_at = timezone('utc', now())
  where id = p_id and status in ('held', 'reserved_grace');
  return found;
end;
$$;

create or replace function public.charity_till_check(p_item uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  shop uuid;
  res_status text;
  until_at timestamptz;
  pulled timestamptz;
begin
  select i.shop_id into shop from public.charity_priced_items i where i.id = p_item;
  if shop is null or not private.charity_can_access_shop(shop) then
    raise exception 'item is not in this shop';
  end if;
  perform public.charity_settle_reservations();
  select r.status, r.reserved_until, r.pulled_at
    into res_status, until_at, pulled
  from public.charity_reservations r
  where r.item_id = p_item
    and r.status in ('sold_online_deposit_retained', 'collected', 'sold_in_store', 'held', 'reserved_grace', 'queued')
  order by r.created_at desc
  limit 1;

  if res_status = 'sold_online_deposit_retained' then
    return jsonb_build_object(
      'block', true,
      'walk_in', false,
      'status', 'sold_online_deposit_retained',
      'title', 'Do not sell this in the shop',
      'detail', 'sold online — deposit retained. The grace window ended without collection.'
    );
  end if;
  if res_status in ('collected', 'sold_in_store') then
    return jsonb_build_object(
      'block', true,
      'walk_in', false,
      'status', res_status,
      'title', 'Do not sell this in the shop',
      'detail', 'This item is already completed.'
    );
  end if;
  if res_status in ('held', 'reserved_grace') and until_at > timezone('utc', now()) then
    return jsonb_build_object(
      'block', false,
      'walk_in', true,
      'status', 'reserved_grace',
      'pulled', pulled is not null,
      'title', 'reserved — grace window',
      'detail', 'A walk-in can buy it. The hold deposit is marked refunded. No card was charged.'
    );
  end if;
  return jsonb_build_object(
    'block', false,
    'walk_in', false,
    'status', res_status,
    'title', 'No till block',
    'detail', 'No online hold is stopping an in-store sale.'
  );
end;
$$;

revoke all on function public.charity_reserve_item(uuid) from public;
revoke all on function public.charity_collect_reservation(uuid, text) from public;
revoke all on function public.charity_walk_in_sale(uuid) from public;
revoke all on function public.charity_mark_reservation_pulled(uuid) from public;
revoke all on function public.charity_till_check(uuid) from public;
grant execute on function public.charity_reserve_item(uuid) to authenticated;
grant execute on function public.charity_collect_reservation(uuid, text) to authenticated;
grant execute on function public.charity_walk_in_sale(uuid) to authenticated;
grant execute on function public.charity_mark_reservation_pulled(uuid) to authenticated;
grant execute on function public.charity_till_check(uuid) to authenticated;

-- Public browse settles expiry first, so a hold that has ended is not still "reserved".
-- Return type is unchanged. Volatility becomes volatile because settlement writes.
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
volatile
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
  perform public.charity_settle_reservations();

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
      where r.item_id = i.id
        and r.status in ('held', 'reserved_grace')
        and r.reserved_until > timezone('utc', now())
    )
  from public.charity_priced_items i
  join public.charity_shops s on s.id = i.shop_id
  where s.public_listing = true
    and i.hidden_from_public = false
    and i.sold_at is null
    and i.price_source = 'shop_band'
    and i.suggested_price_gbp is not null
    and i.created_at >= timezone('utc', now()) - make_interval(days => s.listing_max_age_days)
    and not exists (
      select 1 from public.charity_reservations done
      where done.item_id = i.id
        and done.status in ('sold_online_deposit_retained', 'sold_in_store', 'collected')
    )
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

-- Scheduled settlement, in addition to the query-time settle above.
-- Safe to re-run. If pg_cron is unavailable this notice is raised and the
-- columns and functions above are kept. Expiry is still applied when reservations are read.
do $$
begin
  create extension if not exists pg_cron with schema extensions;
  if exists (select 1 from cron.job where jobname = 'charity-settle-reservations') then
    perform cron.unschedule('charity-settle-reservations');
  end if;
  perform cron.schedule(
    'charity-settle-reservations',
    '*/5 * * * *',
    $cron$select public.charity_settle_reservations();$cron$
  );
exception
  when others then
    raise notice 'charity-settle-reservations was not scheduled: %', sqlerrm;
end $$;
