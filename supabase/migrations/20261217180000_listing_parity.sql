-- Listing parity: official channel metadata, auto-delist log, reprice/relist
-- history, HQ roles, audit log, and Gift Aid sales.
--
-- NOT applied to the live Supabase project by this change.
-- Run it yourself after 20261217120000_listing_workflow.sql.
-- Tokens for Shopify, Etsy, and eBay stay in Edge secrets. This schema
-- does not store API keys and it does not store scraped listings.

-- ── regions and the wider staff roles ────────────────────────────────────────

create table if not exists public.charity_regions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.charity_organisations (id) on delete cascade,
  name text not null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint charity_regions_name_len check (char_length(trim(name)) between 2 and 80)
);

comment on table public.charity_regions is
  'A region inside a charity chain. Regional managers are scoped to one region.';

create index if not exists charity_regions_org_idx
  on public.charity_regions (organisation_id, name);

alter table public.charity_shops
  add column if not exists region_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'charity_shops_region_fk'
  ) then
    alter table public.charity_shops
      add constraint charity_shops_region_fk
      foreign key (region_id) references public.charity_regions (id) on delete set null;
  end if;
end $$;

create index if not exists charity_shops_region_idx
  on public.charity_shops (region_id)
  where region_id is not null;

alter table public.charity_memberships
  add column if not exists region_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'charity_memberships_region_fk'
  ) then
    alter table public.charity_memberships
      add constraint charity_memberships_region_fk
      foreign key (region_id) references public.charity_regions (id) on delete set null;
  end if;
end $$;

alter table public.charity_memberships drop constraint if exists charity_memberships_role_check;
alter table public.charity_memberships
  add constraint charity_memberships_role_check check (
    role in (
      'chain_admin',
      'shop_manager',
      'volunteer',
      'hq_admin',
      'regional_manager',
      'trustee_readonly'
    )
  );

alter table public.charity_memberships drop constraint if exists charity_memberships_shop_for_floor;
alter table public.charity_memberships
  add constraint charity_memberships_shop_for_floor check (
    role in ('chain_admin', 'hq_admin', 'trustee_readonly')
    or (role = 'regional_manager' and region_id is not null)
    or shop_id is not null
  );

comment on column public.charity_memberships.role is
  'hq_admin and trustee_readonly cover the organisation. regional_manager covers region_id. shop_manager and volunteer cover shop_id. trustee_readonly cannot write.';

-- ── listing floor and schedule anchors ───────────────────────────────────────

alter table public.charity_workflow_listings
  add column if not exists floor_price_gbp numeric(8, 2),
  add column if not exists last_reprice_at timestamptz,
  add column if not exists last_relist_at timestamptz,
  add column if not exists sold_channel text;

alter table public.charity_workflow_listings drop constraint if exists charity_workflow_listings_floor_check;
alter table public.charity_workflow_listings
  add constraint charity_workflow_listings_floor_check check (
    floor_price_gbp is null or (floor_price_gbp > 0 and floor_price_gbp <= price_gbp)
  );

comment on column public.charity_workflow_listings.floor_price_gbp is
  'The reprice schedule will not drop the price below this. Null uses cost, or £0.01 when cost is blank.';

alter table public.charity_listing_exports drop constraint if exists charity_listing_exports_marketplace_check;
alter table public.charity_listing_exports
  add constraint charity_listing_exports_marketplace_check check (
    marketplace in ('ebay', 'vinted', 'depop', 'etsy', 'facebook', 'shopify', 'tiktok')
  );

comment on table public.charity_listing_exports is
  'eBay, Shopify, and Etsy use official APIs. Vinted, Depop, TikTok Shop, and Facebook Marketplace stay assisted until a partner API exists. Nothing here is scraped.';

-- ── immutable price and relist history ───────────────────────────────────────

create table if not exists public.charity_listing_price_events (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.charity_workflow_listings (id) on delete cascade,
  event_kind text not null,
  previous_gbp numeric(8, 2) not null,
  next_gbp numeric(8, 2) not null,
  floor_gbp numeric(8, 2) not null,
  detail text not null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint charity_listing_price_events_kind_check check (
    event_kind in ('price_drop', 'held_at_floor', 'relist')
  ),
  constraint charity_listing_price_events_money_check check (
    previous_gbp > 0 and next_gbp > 0 and floor_gbp > 0
    and next_gbp >= floor_gbp
  )
);

comment on table public.charity_listing_price_events is
  'Append-only log of scheduled price drops, floor holds, and relist marks.';

create index if not exists charity_listing_price_events_listing_idx
  on public.charity_listing_price_events (listing_id, created_at desc);

create table if not exists public.charity_listing_delist_log (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.charity_workflow_listings (id) on delete cascade,
  marketplace text not null,
  external_id text,
  result text not null,
  detail text not null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint charity_listing_delist_log_market_check check (
    marketplace in ('ebay', 'vinted', 'depop', 'etsy', 'facebook', 'shopify', 'tiktok')
  ),
  constraint charity_listing_delist_log_result_check check (
    result in ('delisted', 'failed', 'manual_reminder')
  ),
  constraint charity_listing_delist_log_detail_check check (char_length(trim(detail)) > 0)
);

comment on table public.charity_listing_delist_log is
  'One row each time a sale tries to end the listing on another channel. Failures stay here for the attention queue.';

create index if not exists charity_listing_delist_log_listing_idx
  on public.charity_listing_delist_log (listing_id, created_at desc);

create index if not exists charity_listing_delist_log_failed_idx
  on public.charity_listing_delist_log (listing_id)
  where result in ('failed', 'manual_reminder');

-- ── channel connection metadata (no tokens) ──────────────────────────────────

create table if not exists public.charity_channel_connections (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.charity_organisations (id) on delete cascade,
  channel text not null,
  status text not null default 'unconfigured',
  shop_domain text not null default '',
  external_shop_id text not null default '',
  note text not null default '',
  updated_at timestamptz not null default timezone('utc', now()),
  constraint charity_channel_connections_channel_check check (
    channel in ('ebay', 'shopify', 'etsy')
  ),
  constraint charity_channel_connections_status_check check (
    status in ('unconfigured', 'connected', 'error')
  ),
  constraint charity_channel_connections_unique unique (organisation_id, channel)
);

comment on table public.charity_channel_connections is
  'Whether the official eBay, Shopify, or Etsy API is connected. Access tokens stay in Supabase Edge secrets, never in this table.';

-- ── audit log ────────────────────────────────────────────────────────────────

create table if not exists public.charity_audit_log (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.charity_organisations (id) on delete cascade,
  shop_id uuid references public.charity_shops (id) on delete set null,
  actor_name text not null default '',
  action text not null,
  subject text not null,
  detail text not null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint charity_audit_log_action_check check (
    action in ('approve', 'price_change', 'export', 'delist', 'role_change')
  ),
  constraint charity_audit_log_text_check check (
    char_length(subject) between 1 and 200
    and char_length(detail) between 1 and 2000
    and char_length(actor_name) <= 80
  )
);

comment on table public.charity_audit_log is
  'Append-only record of approvals, price changes, exports, delists, and role changes.';

create index if not exists charity_audit_log_org_created_idx
  on public.charity_audit_log (organisation_id, created_at desc);

create index if not exists charity_audit_log_shop_idx
  on public.charity_audit_log (shop_id, created_at desc)
  where shop_id is not null;

-- ── Gift Aid donors and sold-item ledger ─────────────────────────────────────

create table if not exists public.charity_gift_aid_donors (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.charity_organisations (id) on delete cascade,
  shop_id uuid references public.charity_shops (id) on delete set null,
  title text not null default '',
  first_name text not null,
  last_name text not null,
  house text not null,
  postcode text not null,
  declaration_ref text not null default '',
  created_at timestamptz not null default timezone('utc', now()),
  constraint charity_gift_aid_donors_name_check check (
    char_length(title) <= 4
    and char_length(trim(first_name)) between 1 and 35
    and char_length(trim(last_name)) between 1 and 35
    and char_length(trim(house)) between 1 and 40
    and char_length(postcode) between 1 and 16
  )
);

comment on table public.charity_gift_aid_donors is
  'Donor name and home address for a Gift Aid declaration. This is the shop record, not an HMRC submission.';

create index if not exists charity_gift_aid_donors_org_idx
  on public.charity_gift_aid_donors (organisation_id);

create table if not exists public.charity_gift_aid_sales (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.charity_organisations (id) on delete cascade,
  shop_id uuid not null references public.charity_shops (id) on delete cascade,
  donor_id uuid not null references public.charity_gift_aid_donors (id) on delete restrict,
  listing_id uuid references public.charity_workflow_listings (id) on delete set null,
  sold_at date not null,
  net_proceeds_gbp numeric(8, 2) not null,
  gift_aid_gbp numeric(8, 2) generated always as (round(net_proceeds_gbp * 0.25, 2)) stored,
  notified boolean not null default false,
  notified_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  constraint charity_gift_aid_sales_amount_check check (
    net_proceeds_gbp > 0 and net_proceeds_gbp <= 5000
  )
);

comment on column public.charity_gift_aid_sales.gift_aid_gbp is
  '25 percent of net proceeds. The HMRC schedule Amount column is net_proceeds_gbp, not this claim.';

comment on column public.charity_gift_aid_sales.notified is
  'Whether the shop has told the donor about this sale. Not sent to HMRC by Marginn.';

create index if not exists charity_gift_aid_sales_shop_sold_idx
  on public.charity_gift_aid_sales (shop_id, sold_at desc);

create index if not exists charity_gift_aid_sales_donor_idx
  on public.charity_gift_aid_sales (donor_id);

-- ── helpers ──────────────────────────────────────────────────────────────────

create or replace function private.charity_is_chain_admin(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.charity_memberships m
    where m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.role in ('chain_admin', 'hq_admin')
      and m.organisation_id = p_org
  );
$$;

create or replace function private.charity_can_access_shop(p_shop uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.charity_memberships m
    join public.charity_shops s on s.id = p_shop
    where m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.organisation_id = s.organisation_id
      and (
        m.role in ('chain_admin', 'hq_admin', 'trustee_readonly')
        or m.shop_id = s.id
        or (
          m.role = 'regional_manager'
          and m.region_id is not null
          and m.region_id = s.region_id
        )
      )
  );
$$;

create or replace function private.charity_can_manage_shop(p_shop uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.charity_memberships m
    join public.charity_shops s on s.id = p_shop
    where m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.organisation_id = s.organisation_id
      and (
        m.role in ('chain_admin', 'hq_admin')
        or (m.role = 'shop_manager' and m.shop_id = s.id)
        or (
          m.role = 'regional_manager'
          and m.region_id is not null
          and m.region_id = s.region_id
        )
      )
  );
$$;

create or replace function private.charity_can_see_membership(p_org uuid, p_shop uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.charity_memberships me
    where me.user_id = (select auth.uid())
      and me.status = 'active'
      and me.organisation_id = p_org
      and (
        me.role in ('chain_admin', 'hq_admin', 'trustee_readonly', 'regional_manager')
        or p_shop is null
        or me.shop_id is null
        or me.shop_id = p_shop
      )
  );
$$;

create or replace function private.charity_can_write_org(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.charity_memberships m
    where m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.organisation_id = p_org
      and m.role in ('chain_admin', 'hq_admin', 'regional_manager', 'shop_manager', 'volunteer')
  );
$$;

revoke all on function private.charity_is_chain_admin(uuid) from public;
revoke all on function private.charity_can_access_shop(uuid) from public;
revoke all on function private.charity_can_manage_shop(uuid) from public;
revoke all on function private.charity_can_see_membership(uuid, uuid) from public;
revoke all on function private.charity_can_write_org(uuid) from public;

grant execute on function private.charity_is_chain_admin(uuid) to authenticated, service_role;
grant execute on function private.charity_can_access_shop(uuid) to authenticated, service_role;
grant execute on function private.charity_can_manage_shop(uuid) to authenticated, service_role;
grant execute on function private.charity_can_see_membership(uuid, uuid) to authenticated, service_role;
grant execute on function private.charity_can_write_org(uuid) to authenticated, service_role;

-- ── scheduled reprice (no external HTTP, no secrets) ─────────────────────────

create or replace function public.run_due_listing_reprices(p_now timestamptz default timezone('utc', now()))
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_count integer := 0;
  rec record;
  floor_gbp numeric;
  next_gbp numeric;
  current_price numeric;
  anchor timestamptz;
begin
  for rec in
    select
      l.id,
      l.price_gbp,
      l.floor_price_gbp,
      l.cost_gbp,
      l.approved_at,
      l.created_at,
      l.last_reprice_at,
      l.last_relist_at,
      s.reprice_every_days,
      s.relist_every_days,
      s.price_step_pct
    from public.charity_workflow_listings l
    join public.charity_selling_strategies s on s.id = l.strategy_id
    where l.workflow_status = 'active'
      and s.kind = 'reprice_relist'
  loop
    current_price := rec.price_gbp;
    if rec.reprice_every_days is not null and rec.price_step_pct is not null then
      anchor := coalesce(rec.last_reprice_at, rec.approved_at, rec.created_at);
      if anchor + make_interval(days => rec.reprice_every_days) <= p_now then
        floor_gbp := coalesce(rec.floor_price_gbp, greatest(0.01, coalesce(rec.cost_gbp, 0)));
        if floor_gbp > rec.price_gbp then
          floor_gbp := rec.price_gbp;
        end if;
        next_gbp := round(rec.price_gbp * (1 - rec.price_step_pct / 100.0), 2);
        if next_gbp < floor_gbp then
          next_gbp := floor_gbp;
        end if;
        if next_gbp < 0.01 then
          next_gbp := 0.01;
        end if;
        if next_gbp >= rec.price_gbp then
          insert into public.charity_listing_price_events (
            listing_id, event_kind, previous_gbp, next_gbp, floor_gbp, detail
          ) values (
            rec.id, 'held_at_floor', rec.price_gbp, rec.price_gbp, floor_gbp,
            'Held at the floor price.'
          );
          update public.charity_workflow_listings
            set last_reprice_at = p_now, updated_at = p_now
            where id = rec.id;
        else
          insert into public.charity_listing_price_events (
            listing_id, event_kind, previous_gbp, next_gbp, floor_gbp, detail
          ) values (
            rec.id, 'price_drop', rec.price_gbp, next_gbp, floor_gbp,
            'Scheduled price drop.'
          );
          update public.charity_workflow_listings
            set price_gbp = next_gbp, last_reprice_at = p_now, updated_at = p_now
            where id = rec.id;
          current_price := next_gbp;
        end if;
        updated_count := updated_count + 1;
      end if;
    end if;

    if rec.relist_every_days is not null then
      anchor := coalesce(rec.last_relist_at, rec.approved_at, rec.created_at);
      if anchor + make_interval(days => rec.relist_every_days) <= p_now then
        insert into public.charity_listing_price_events (
          listing_id, event_kind, previous_gbp, next_gbp, floor_gbp, detail
        ) values (
          rec.id,
          'relist',
          current_price,
          current_price,
          least(
            current_price,
            coalesce(rec.floor_price_gbp, greatest(0.01, coalesce(rec.cost_gbp, 0)))
          ),
          'Relist is due on connected official channels.'
        );
        update public.charity_workflow_listings
          set last_relist_at = p_now, updated_at = p_now
          where id = rec.id;
        updated_count := updated_count + 1;
      end if;
    end if;
  end loop;
  return updated_count;
end;
$$;

comment on function public.run_due_listing_reprices(timestamptz) is
  'Hourly schedule target. Drops active reprice-plan prices down to the floor and marks relists due. Does not call marketplace APIs.';

revoke all on function public.run_due_listing_reprices(timestamptz) from public, anon, authenticated;
grant execute on function public.run_due_listing_reprices(timestamptz) to service_role;

-- pg_cron schedule. Runs when the extension is available (Supabase can enable it).
-- On a server without pg_cron the function above still exists and can be called by service_role.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema extensions;
    if not exists (select 1 from cron.job where jobname = 'listing-reprice-relist-hourly') then
      perform cron.schedule(
        'listing-reprice-relist-hourly',
        '15 * * * *',
        $cron$select public.run_due_listing_reprices();$cron$
      );
    end if;
  else
    raise notice 'pg_cron is not installed. public.run_due_listing_reprices() is ready. Enable pg_cron and re-run this migration to schedule listing-reprice-relist-hourly at minute 15.';
  end if;
end $$;

-- ── immutability ─────────────────────────────────────────────────────────────

create or replace function private.charity_reject_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'This log is append-only';
end;
$$;

revoke all on function private.charity_reject_mutation() from public;

drop trigger if exists charity_listing_price_events_immutable on public.charity_listing_price_events;
create trigger charity_listing_price_events_immutable
  before update or delete on public.charity_listing_price_events
  for each row execute function private.charity_reject_mutation();

drop trigger if exists charity_listing_delist_log_immutable on public.charity_listing_delist_log;
create trigger charity_listing_delist_log_immutable
  before update or delete on public.charity_listing_delist_log
  for each row execute function private.charity_reject_mutation();

drop trigger if exists charity_audit_log_immutable on public.charity_audit_log;
create trigger charity_audit_log_immutable
  before update or delete on public.charity_audit_log
  for each row execute function private.charity_reject_mutation();

-- ── grants ───────────────────────────────────────────────────────────────────

alter table public.charity_regions enable row level security;
alter table public.charity_listing_price_events enable row level security;
alter table public.charity_listing_delist_log enable row level security;
alter table public.charity_channel_connections enable row level security;
alter table public.charity_audit_log enable row level security;
alter table public.charity_gift_aid_donors enable row level security;
alter table public.charity_gift_aid_sales enable row level security;

revoke all on table public.charity_regions from public, anon;
revoke all on table public.charity_listing_price_events from public, anon;
revoke all on table public.charity_listing_delist_log from public, anon;
revoke all on table public.charity_channel_connections from public, anon;
revoke all on table public.charity_audit_log from public, anon;
revoke all on table public.charity_gift_aid_donors from public, anon;
revoke all on table public.charity_gift_aid_sales from public, anon;

grant select, insert, update, delete on table public.charity_regions to authenticated;
grant select, insert on table public.charity_listing_price_events to authenticated;
grant select, insert on table public.charity_listing_delist_log to authenticated;
grant select, insert, update on table public.charity_channel_connections to authenticated;
grant select, insert on table public.charity_audit_log to authenticated;
grant select, insert, update on table public.charity_gift_aid_donors to authenticated;
grant select, insert, update on table public.charity_gift_aid_sales to authenticated;

grant all on table public.charity_regions to service_role;
grant all on table public.charity_listing_price_events to service_role;
grant all on table public.charity_listing_delist_log to service_role;
grant all on table public.charity_channel_connections to service_role;
grant all on table public.charity_audit_log to service_role;
grant all on table public.charity_gift_aid_donors to service_role;
grant all on table public.charity_gift_aid_sales to service_role;

-- ── policies ─────────────────────────────────────────────────────────────────

drop policy if exists charity_regions_select on public.charity_regions;
create policy charity_regions_select
  on public.charity_regions
  for select
  to authenticated
  using ((select private.charity_is_org_member(organisation_id)));

drop policy if exists charity_regions_write on public.charity_regions;
create policy charity_regions_write
  on public.charity_regions
  for all
  to authenticated
  using ((select private.charity_is_chain_admin(organisation_id)))
  with check ((select private.charity_is_chain_admin(organisation_id)));

drop policy if exists charity_price_events_select on public.charity_listing_price_events;
create policy charity_price_events_select
  on public.charity_listing_price_events
  for select
  to authenticated
  using (
    exists (
      select 1 from public.charity_workflow_listings l
      where l.id = listing_id
        and (select private.charity_can_access_shop(l.shop_id))
    )
  );

drop policy if exists charity_price_events_insert on public.charity_listing_price_events;
create policy charity_price_events_insert
  on public.charity_listing_price_events
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.charity_workflow_listings l
      where l.id = listing_id
        and (select private.charity_can_write_org(l.organisation_id))
        and (select private.charity_can_access_shop(l.shop_id))
    )
  );

drop policy if exists charity_delist_log_select on public.charity_listing_delist_log;
create policy charity_delist_log_select
  on public.charity_listing_delist_log
  for select
  to authenticated
  using (
    exists (
      select 1 from public.charity_workflow_listings l
      where l.id = listing_id
        and (select private.charity_can_access_shop(l.shop_id))
    )
  );

drop policy if exists charity_delist_log_insert on public.charity_listing_delist_log;
create policy charity_delist_log_insert
  on public.charity_listing_delist_log
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.charity_workflow_listings l
      where l.id = listing_id
        and (select private.charity_can_write_org(l.organisation_id))
        and (select private.charity_can_access_shop(l.shop_id))
    )
  );

drop policy if exists charity_channel_connections_select on public.charity_channel_connections;
create policy charity_channel_connections_select
  on public.charity_channel_connections
  for select
  to authenticated
  using ((select private.charity_is_org_member(organisation_id)));

drop policy if exists charity_channel_connections_write on public.charity_channel_connections;
create policy charity_channel_connections_write
  on public.charity_channel_connections
  for all
  to authenticated
  using ((select private.charity_is_chain_admin(organisation_id)))
  with check ((select private.charity_is_chain_admin(organisation_id)));

drop policy if exists charity_audit_log_select on public.charity_audit_log;
create policy charity_audit_log_select
  on public.charity_audit_log
  for select
  to authenticated
  using ((select private.charity_is_org_member(organisation_id)));

drop policy if exists charity_audit_log_insert on public.charity_audit_log;
create policy charity_audit_log_insert
  on public.charity_audit_log
  for insert
  to authenticated
  with check ((select private.charity_can_write_org(organisation_id)));

drop policy if exists charity_gift_aid_donors_select on public.charity_gift_aid_donors;
create policy charity_gift_aid_donors_select
  on public.charity_gift_aid_donors
  for select
  to authenticated
  using ((select private.charity_is_org_member(organisation_id)));

drop policy if exists charity_gift_aid_donors_write on public.charity_gift_aid_donors;
create policy charity_gift_aid_donors_write
  on public.charity_gift_aid_donors
  for all
  to authenticated
  using (
    (select private.charity_is_chain_admin(organisation_id))
    or (shop_id is not null and (select private.charity_can_manage_shop(shop_id)))
  )
  with check (
    (select private.charity_is_chain_admin(organisation_id))
    or (shop_id is not null and (select private.charity_can_manage_shop(shop_id)))
  );

drop policy if exists charity_gift_aid_sales_select on public.charity_gift_aid_sales;
create policy charity_gift_aid_sales_select
  on public.charity_gift_aid_sales
  for select
  to authenticated
  using ((select private.charity_can_access_shop(shop_id)));

drop policy if exists charity_gift_aid_sales_write on public.charity_gift_aid_sales;
create policy charity_gift_aid_sales_write
  on public.charity_gift_aid_sales
  for all
  to authenticated
  using ((select private.charity_can_manage_shop(shop_id)))
  with check (
    (select private.charity_can_manage_shop(shop_id))
    and organisation_id = (select s.organisation_id from public.charity_shops s where s.id = shop_id)
  );

-- Trustees can read workflow rows through the existing select policies.
-- These restrictive policies stop them writing.
drop policy if exists charity_workflow_listings_no_trustee_insert on public.charity_workflow_listings;
create policy charity_workflow_listings_no_trustee_insert
  on public.charity_workflow_listings
  as restrictive
  for insert
  to authenticated
  with check ((select private.charity_can_write_org(organisation_id)));

drop policy if exists charity_workflow_listings_no_trustee_update on public.charity_workflow_listings;
create policy charity_workflow_listings_no_trustee_update
  on public.charity_workflow_listings
  as restrictive
  for update
  to authenticated
  using ((select private.charity_can_write_org(organisation_id)))
  with check ((select private.charity_can_write_org(organisation_id)));

drop policy if exists charity_listing_exports_no_trustee_insert on public.charity_listing_exports;
create policy charity_listing_exports_no_trustee_insert
  on public.charity_listing_exports
  as restrictive
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.charity_workflow_listings l
      where l.id = listing_id
        and (select private.charity_can_write_org(l.organisation_id))
    )
  );

drop policy if exists charity_listing_exports_no_trustee_update on public.charity_listing_exports;
create policy charity_listing_exports_no_trustee_update
  on public.charity_listing_exports
  as restrictive
  for update
  to authenticated
  using (
    exists (
      select 1 from public.charity_workflow_listings l
      where l.id = listing_id
        and (select private.charity_can_write_org(l.organisation_id))
    )
  )
  with check (
    exists (
      select 1 from public.charity_workflow_listings l
      where l.id = listing_id
        and (select private.charity_can_write_org(l.organisation_id))
    )
  );

drop policy if exists charity_memberships_insert on public.charity_memberships;
create policy charity_memberships_insert
  on public.charity_memberships
  for insert
  to authenticated
  with check (
    user_id is null
    and status = 'invited'
    and (
      (
        (select private.charity_is_chain_admin(organisation_id))
        and role in (
          'chain_admin', 'hq_admin', 'regional_manager', 'shop_manager', 'volunteer', 'trustee_readonly'
        )
      )
      or (
        role in ('volunteer', 'shop_manager')
        and shop_id is not null
        and (select private.charity_can_manage_shop(shop_id))
      )
    )
  );

drop policy if exists charity_memberships_update on public.charity_memberships;
create policy charity_memberships_update
  on public.charity_memberships
  for update
  to authenticated
  using (
    (select private.charity_is_chain_admin(organisation_id))
    or (
      role in ('volunteer', 'shop_manager')
      and shop_id is not null
      and (select private.charity_can_manage_shop(shop_id))
    )
  )
  with check (
    (select private.charity_is_chain_admin(organisation_id))
    or (
      role in ('volunteer', 'shop_manager', 'trustee_readonly')
      and (
        shop_id is not null
        or role = 'trustee_readonly'
      )
      and (
        role = 'trustee_readonly'
        or (select private.charity_can_manage_shop(shop_id))
      )
    )
  );
