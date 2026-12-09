-- High-value marketplace: listings, sandbox eBay tokens, Stripe Connect placeholder.
-- Not applied to the live project. Run this yourself after the earlier charity migrations.
-- Public readers see listed rows only, and never collection codes or eBay tokens.

alter table public.charity_shops
  alter column send_online_threshold_gbp set default 25;

comment on column public.charity_shops.send_online_threshold_gbp is
  'High-value flag when the online estimate is at least this many pounds. Default 25 for new shops. A confirmed premium brand also flags the item in the app.';

alter table public.charity_shops
  add column if not exists postage_gbp numeric(8, 2) not null default 3.95,
  add column if not exists commission_rate numeric(4, 3) not null default 0.060;

alter table public.charity_shops
  drop constraint if exists charity_shops_postage_check;
alter table public.charity_shops
  add constraint charity_shops_postage_check check (postage_gbp >= 0 and postage_gbp <= 40);

alter table public.charity_shops
  drop constraint if exists charity_shops_commission_check;
alter table public.charity_shops
  add constraint charity_shops_commission_check check (commission_rate >= 0.050 and commission_rate <= 0.080);

comment on column public.charity_shops.postage_gbp is
  'Buy-and-post postage in pounds. The shop sets it. Not a carrier quote.';

comment on column public.charity_shops.commission_rate is
  'Placeholder application fee as a fraction (0.060 = 6%). Allowed 5% to 8%. Not collected. Stripe Connect is not live.';

-- ── listings ────────────────────────────────────────────────────────────────

create table if not exists public.charity_marketplace_listings (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.charity_shops (id) on delete cascade,
  priced_item_id uuid references public.charity_priced_items (id) on delete set null,
  title text not null,
  description text not null default '',
  price_gbp numeric(8, 2) not null,
  condition text not null default '',
  size_label text not null default '',
  category text not null default '',
  brand text not null default '',
  photo_urls text[] not null default '{}',
  status text not null default 'listed',
  fulfilment text not null default 'none',
  tracking_number text not null default '',
  collection_code text not null default '',
  postage_gbp numeric(8, 2) not null default 3.95,
  ebay_sku text not null default '',
  ebay_offer_id text not null default '',
  ebay_listing_id text not null default '',
  ebay_status text not null default 'not_connected',
  ebay_sync_note text not null default '',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint charity_marketplace_listings_title_len check (char_length(trim(title)) >= 2),
  constraint charity_marketplace_listings_price_check check (price_gbp > 0 and price_gbp <= 5000),
  constraint charity_marketplace_listings_status_check check (status in ('listed', 'reserved', 'sold', 'withdrawn')),
  constraint charity_marketplace_listings_fulfilment_check check (fulfilment in ('none', 'collect', 'post')),
  constraint charity_marketplace_listings_ebay_status_check check (
    ebay_status in ('not_connected', 'sandbox_published', 'withdraw_pending', 'withdrawn')
  )
);

comment on table public.charity_marketplace_listings is
  'High-value items the shop chose to list. Public browse uses charity_browse_marketplace and does not return collection codes.';

create index if not exists charity_marketplace_listings_shop_status_idx
  on public.charity_marketplace_listings (shop_id, status);

create index if not exists charity_marketplace_listings_listed_idx
  on public.charity_marketplace_listings (created_at desc)
  where status = 'listed';

-- ── eBay sandbox tokens (service role only) ─────────────────────────────────

create table if not exists public.charity_ebay_accounts (
  shop_id uuid primary key references public.charity_shops (id) on delete cascade,
  environment text not null default 'sandbox',
  refresh_token text,
  ebay_user_id text,
  connected_at timestamptz,
  constraint charity_ebay_accounts_env_check check (environment = 'sandbox')
);

comment on table public.charity_ebay_accounts is
  'Per-shop eBay refresh token. Sandbox only. No policy grants this table to anon, authenticated, or volunteers. The edge function uses the service role.';

-- ── Stripe Connect placeholder ──────────────────────────────────────────────

create table if not exists public.charity_stripe_connect (
  shop_id uuid primary key references public.charity_shops (id) on delete cascade,
  status text not null default 'not_started',
  test_account_id text,
  created_at timestamptz not null default timezone('utc', now()),
  constraint charity_stripe_connect_status_check check (status in ('not_started', 'scaffold')),
  constraint charity_stripe_connect_account_check check (test_account_id is null or test_account_id like 'acct_%')
);

comment on table public.charity_stripe_connect is
  'Not live. status scaffold is a placeholder. No live secret keys. Onboarding is not started from this table.';

-- ── public browse (no codes, no tokens, no online-estimate internals) ───────

create or replace function public.charity_browse_marketplace()
returns table (
  id uuid,
  title text,
  description text,
  price_gbp numeric,
  condition text,
  size_label text,
  category text,
  brand text,
  shop_name text,
  town text,
  postage_gbp numeric,
  status text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    l.id,
    l.title,
    l.description,
    l.price_gbp,
    l.condition,
    l.size_label,
    l.category,
    l.brand,
    s.name,
    s.town,
    l.postage_gbp,
    l.status
  from public.charity_marketplace_listings l
  join public.charity_shops s on s.id = l.shop_id
  where l.status = 'listed';
$$;

comment on function public.charity_browse_marketplace() is
  'Public high-value listings. Omits collection codes, tracking, eBay ids, and the shop send-online threshold.';

create or replace function public.charity_reserve_marketplace_listing(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  code text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to reserve';
  end if;
  code := lpad((floor(random() * 1000000))::int::text, 6, '0');
  update public.charity_marketplace_listings
  set status = 'reserved',
      fulfilment = 'collect',
      collection_code = code,
      ebay_status = case when ebay_listing_id = '' then 'not_connected' else 'withdraw_pending' end,
      ebay_sync_note = 'Reserved on Marginn. Withdraw the eBay offer.',
      updated_at = timezone('utc', now())
  where id = p_id
    and status = 'listed';
  if not found then
    raise exception 'Listing is not available';
  end if;
  return code;
end;
$$;

create or replace function public.charity_ebay_connection(p_shop uuid)
returns table (connected boolean, environment text)
language sql
stable
security definer
set search_path = public
as $$
  select
    (a.refresh_token is not null),
    coalesce(a.environment, 'sandbox')
  from public.charity_shops s
  left join public.charity_ebay_accounts a on a.shop_id = s.id
  where s.id = p_shop
    and private.charity_can_access_shop(p_shop);
$$;

comment on function public.charity_ebay_connection(uuid) is
  'Whether a sandbox token exists. Does not return the token. Shop staff only.';

revoke all on function public.charity_browse_marketplace() from public;
revoke all on function public.charity_reserve_marketplace_listing(uuid) from public;
revoke all on function public.charity_ebay_connection(uuid) from public;

grant execute on function public.charity_browse_marketplace() to anon, authenticated;
grant execute on function public.charity_reserve_marketplace_listing(uuid) to authenticated;
grant execute on function public.charity_ebay_connection(uuid) to authenticated;

-- ── RLS ─────────────────────────────────────────────────────────────────────

alter table public.charity_marketplace_listings enable row level security;
alter table public.charity_ebay_accounts enable row level security;
alter table public.charity_stripe_connect enable row level security;

revoke all on table public.charity_marketplace_listings from public, anon;
revoke all on table public.charity_ebay_accounts from public, anon, authenticated;
revoke all on table public.charity_stripe_connect from public, anon;

grant select, insert, update on table public.charity_marketplace_listings to authenticated;
grant all on table public.charity_marketplace_listings to service_role;
grant all on table public.charity_ebay_accounts to service_role;
grant select on table public.charity_stripe_connect to authenticated;
grant all on table public.charity_stripe_connect to service_role;

drop policy if exists charity_marketplace_listings_select on public.charity_marketplace_listings;
create policy charity_marketplace_listings_select
  on public.charity_marketplace_listings
  for select
  to authenticated
  using (private.charity_can_access_shop(shop_id));

drop policy if exists charity_marketplace_listings_insert on public.charity_marketplace_listings;
create policy charity_marketplace_listings_insert
  on public.charity_marketplace_listings
  for insert
  to authenticated
  with check (private.charity_can_access_shop(shop_id));

drop policy if exists charity_marketplace_listings_update on public.charity_marketplace_listings;
create policy charity_marketplace_listings_update
  on public.charity_marketplace_listings
  for update
  to authenticated
  using (private.charity_can_access_shop(shop_id))
  with check (private.charity_can_access_shop(shop_id));

drop policy if exists charity_stripe_connect_select on public.charity_stripe_connect;
create policy charity_stripe_connect_select
  on public.charity_stripe_connect
  for select
  to authenticated
  using (private.charity_can_manage_shop(shop_id));
