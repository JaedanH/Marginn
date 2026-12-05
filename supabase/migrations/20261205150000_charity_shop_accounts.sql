-- Charity shop pilot: organisations (chains), shops, staff memberships,
-- pricing sessions, and priced items. Row level security is on every table.
-- This file is not applied by the app. Run it yourself in Supabase when ready.
--
-- Authorisation uses membership rows, never auth.jwt() user_metadata
-- (that claim is editable by the user).

create schema if not exists private;

revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ── organisations (a charity, one shop or a chain) ───────────────────────────

create table if not exists public.charity_organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_user_id uuid not null references auth.users (id) on delete restrict,
  plan text not null default 'none',
  paid_shop_seats integer not null default 1,
  stripe_customer_id text,
  stripe_subscription_id text,
  created_at timestamptz not null default timezone('utc', now()),
  constraint charity_organisations_name_len check (char_length(trim(name)) >= 2),
  constraint charity_organisations_plan_check check (plan in ('none', 'charity_shop')),
  constraint charity_organisations_seats_check check (paid_shop_seats >= 1 and paid_shop_seats <= 50)
);

comment on table public.charity_organisations is
  'A charity account. plan none is the free pilot (one shop). charity_shop is a flat monthly fee per paid seat, with unlimited pricing scans.';

comment on column public.charity_organisations.paid_shop_seats is
  'How many shops the paid plan covers. Ignored while plan is none (the pilot allows one shop).';

alter table public.profiles
  add column if not exists charity_shop_seats integer not null default 1;

create index if not exists charity_organisations_owner_idx
  on public.charity_organisations (owner_user_id);

-- ── shops ────────────────────────────────────────────────────────────────────

create table if not exists public.charity_shops (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.charity_organisations (id) on delete cascade,
  name text not null,
  town text,
  created_at timestamptz not null default timezone('utc', now()),
  constraint charity_shops_name_len check (char_length(trim(name)) >= 2)
);

comment on table public.charity_shops is
  'A physical shop belonging to a charity organisation.';

create index if not exists charity_shops_organisation_idx
  on public.charity_shops (organisation_id);

-- ── memberships ──────────────────────────────────────────────────────────────

create table if not exists public.charity_memberships (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.charity_organisations (id) on delete cascade,
  shop_id uuid references public.charity_shops (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  email text not null,
  role text not null,
  status text not null default 'invited',
  created_at timestamptz not null default timezone('utc', now()),
  constraint charity_memberships_role_check check (
    role in ('chain_admin', 'shop_manager', 'volunteer')
  ),
  constraint charity_memberships_status_check check (
    status in ('invited', 'active', 'revoked')
  ),
  constraint charity_memberships_email_shape check (
    position('@' in email) > 1 and email = lower(email)
  ),
  constraint charity_memberships_shop_for_floor check (
    role = 'chain_admin' or shop_id is not null
  )
);

comment on table public.charity_memberships is
  'Staff and volunteers. shop_id null means the whole organisation (chain admins). Invites stay user_id null until charity_accept_my_invites links the signed-in email.';

create unique index if not exists charity_memberships_org_email_open_uidx
  on public.charity_memberships (organisation_id, email)
  where status in ('invited', 'active');

create index if not exists charity_memberships_user_status_idx
  on public.charity_memberships (user_id, status)
  where user_id is not null;

create index if not exists charity_memberships_shop_idx
  on public.charity_memberships (shop_id)
  where shop_id is not null;

create index if not exists charity_memberships_organisation_idx
  on public.charity_memberships (organisation_id);

-- ── sessions and priced items ────────────────────────────────────────────────

create table if not exists public.charity_pricing_sessions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.charity_organisations (id) on delete cascade,
  shop_id uuid not null references public.charity_shops (id) on delete cascade,
  started_by uuid references auth.users (id) on delete set null,
  label text,
  started_at timestamptz not null default timezone('utc', now()),
  ended_at timestamptz
);

comment on table public.charity_pricing_sessions is
  'One bag or sitting of pricing on the shop floor.';

create index if not exists charity_pricing_sessions_shop_started_idx
  on public.charity_pricing_sessions (shop_id, started_at desc);

create table if not exists public.charity_priced_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.charity_organisations (id) on delete cascade,
  shop_id uuid not null references public.charity_shops (id) on delete cascade,
  session_id uuid references public.charity_pricing_sessions (id) on delete set null,
  priced_by uuid references auth.users (id) on delete set null,
  category text not null,
  brand text not null default '',
  style text not null default '',
  condition text not null,
  suggested_price_gbp numeric(8, 2),
  price_low_gbp numeric(8, 2),
  price_high_gbp numeric(8, 2),
  price_source text not null,
  sell_online boolean not null default false,
  online_reason text,
  online_value_gbp numeric(8, 2),
  online_value_source text not null,
  identification_source text not null,
  gift_aid boolean not null default false,
  donor_reference text,
  image_url text,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  constraint charity_priced_items_price_source_check check (
    price_source in ('shop_band', 'unavailable')
  ),
  constraint charity_priced_items_online_reason_check check (
    online_reason is null or online_reason in ('live_value', 'brand_check')
  ),
  constraint charity_priced_items_online_source_check check (
    online_value_source in ('live', 'unavailable')
  ),
  constraint charity_priced_items_identification_source_check check (
    identification_source in ('analyse-item', 'staff', 'unavailable')
  ),
  constraint charity_priced_items_prices_nonneg check (
    (suggested_price_gbp is null or suggested_price_gbp >= 0)
    and (price_low_gbp is null or price_low_gbp >= 0)
    and (price_high_gbp is null or price_high_gbp >= 0)
    and (online_value_gbp is null or online_value_gbp >= 0)
  ),
  constraint charity_priced_items_live_value_check check (
    (online_value_source = 'live' and online_value_gbp is not null)
    or (online_value_source = 'unavailable' and online_value_gbp is null)
  ),
  constraint charity_priced_items_donor_ref_len check (
    donor_reference is null or char_length(donor_reference) <= 80
  )
);

comment on table public.charity_priced_items is
  'Items priced for the rail. suggested_price_gbp comes from the in-app shop price guide (price_source shop_band) or is null. online_value_gbp is set only when marketplace sold prices were actually returned.';

comment on column public.charity_priced_items.price_source is
  'shop_band = rail price aimed at a sale within about two weeks. Not an online price. unavailable = category or condition was missing.';

comment on column public.charity_priced_items.sell_online is
  'Send-online flag. The rail price stays in suggested_price_gbp either way.';

comment on column public.charity_priced_items.gift_aid is
  'Optional flag that the shop believes this donation is Gift Aid eligible. 25p per £1 is a claim, not part of the rail price.';

create index if not exists charity_priced_items_shop_created_idx
  on public.charity_priced_items (shop_id, created_at desc);

create index if not exists charity_priced_items_session_idx
  on public.charity_priced_items (session_id)
  where session_id is not null;

-- ── helpers (private schema, not exposed by PostgREST) ───────────────────────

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
    where m.user_id = auth.uid()
      and m.status = 'active'
      and m.role = 'chain_admin'
      and m.organisation_id = p_org
  );
$$;

create or replace function private.charity_is_org_member(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.charity_memberships m
    where m.user_id = auth.uid()
      and m.status = 'active'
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
    where m.user_id = auth.uid()
      and m.status = 'active'
      and m.organisation_id = s.organisation_id
      and (m.role = 'chain_admin' or m.shop_id = s.id)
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
    where m.user_id = auth.uid()
      and m.status = 'active'
      and m.organisation_id = s.organisation_id
      and (
        m.role = 'chain_admin'
        or (m.role = 'shop_manager' and m.shop_id = s.id)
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
    where me.user_id = auth.uid()
      and me.status = 'active'
      and me.organisation_id = p_org
      and (
        me.role = 'chain_admin'
        or p_shop is null
        or me.shop_id is null
        or me.shop_id = p_shop
      )
  );
$$;

revoke all on function private.charity_is_chain_admin(uuid) from public;
revoke all on function private.charity_is_org_member(uuid) from public;
revoke all on function private.charity_can_access_shop(uuid) from public;
revoke all on function private.charity_can_manage_shop(uuid) from public;
revoke all on function private.charity_can_see_membership(uuid, uuid) from public;

grant execute on function private.charity_is_chain_admin(uuid) to authenticated, service_role;
grant execute on function private.charity_is_org_member(uuid) to authenticated, service_role;
grant execute on function private.charity_can_access_shop(uuid) to authenticated, service_role;
grant execute on function private.charity_can_manage_shop(uuid) to authenticated, service_role;
grant execute on function private.charity_can_see_membership(uuid, uuid) to authenticated, service_role;

-- ── guards ───────────────────────────────────────────────────────────────────

create or replace function public.charity_organisations_guard()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    if new.owner_user_id is distinct from old.owner_user_id then
      raise exception 'owner cannot be reassigned';
    end if;
    if new.plan is distinct from old.plan
       or new.paid_shop_seats is distinct from old.paid_shop_seats
       or new.stripe_customer_id is distinct from old.stripe_customer_id
       or new.stripe_subscription_id is distinct from old.stripe_subscription_id then
      if current_user not in ('service_role', 'postgres', 'supabase_admin') then
        raise exception 'plan and billing ids are applied by checkout, not from the shop floor';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists charity_organisations_guard on public.charity_organisations;
create trigger charity_organisations_guard
  before update on public.charity_organisations
  for each row
  execute procedure public.charity_organisations_guard();

create or replace function public.charity_enforce_shop_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  current_plan text;
  seats integer;
  shop_count integer;
  max_shops integer;
begin
  select plan, paid_shop_seats into current_plan, seats
  from public.charity_organisations
  where id = new.organisation_id;

  select count(*) into shop_count
  from public.charity_shops
  where organisation_id = new.organisation_id;

  max_shops := case
    when current_plan = 'charity_shop' then greatest(coalesce(seats, 1), 1)
    else 1
  end;

  if shop_count >= max_shops then
    raise exception 'Shop limit reached for plan %. Upgrade the charity plan to add another shop.', coalesce(current_plan, 'none');
  end if;

  return new;
end;
$$;

drop trigger if exists charity_enforce_shop_limit on public.charity_shops;
create trigger charity_enforce_shop_limit
  before insert on public.charity_shops
  for each row
  execute procedure public.charity_enforce_shop_limit();

create or replace function public.charity_memberships_guard()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.email := lower(trim(new.email));
  if position('@' in new.email) < 2 then
    raise exception 'a real email is required';
  end if;

  if tg_op = 'UPDATE' then
    if new.organisation_id is distinct from old.organisation_id then
      raise exception 'organisation_id is fixed';
    end if;
    if new.email is distinct from old.email then
      raise exception 'email is fixed';
    end if;
    if new.user_id is distinct from old.user_id then
      if old.user_id is not null or new.user_id is distinct from auth.uid() then
        raise exception 'only an invited person can link their own account';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists charity_memberships_guard on public.charity_memberships;
create trigger charity_memberships_guard
  before insert or update on public.charity_memberships
  for each row
  execute procedure public.charity_memberships_guard();

create or replace function public.charity_one_admin_org()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1
    from public.charity_memberships m
    where m.user_id = new.owner_user_id
      and m.role = 'chain_admin'
      and m.status = 'active'
  ) then
    raise exception 'this account already administers a charity';
  end if;
  return new;
end;
$$;

drop trigger if exists charity_one_admin_org on public.charity_organisations;
create trigger charity_one_admin_org
  before insert on public.charity_organisations
  for each row
  execute procedure public.charity_one_admin_org();

-- ── RPCs the browser calls ───────────────────────────────────────────────────

create or replace function public.charity_create_organisation(
  p_name text,
  p_shop_name text,
  p_town text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  em text;
  org_id uuid;
  plan_name text := 'none';
  seats integer := 1;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  if char_length(trim(coalesce(p_name, ''))) < 2
     or char_length(trim(coalesce(p_shop_name, ''))) < 2 then
    raise exception 'charity name and shop name are required';
  end if;

  select lower(email) into em from auth.users where id = uid;

  select case when p.plan = 'charity_shop' then 'charity_shop' else 'none' end,
         case
           when p.plan = 'charity_shop' then greatest(coalesce(p.charity_shop_seats, 1), 1)
           else 1
         end
  into plan_name, seats
  from public.profiles p
  where p.id = uid;

  insert into public.charity_organisations (name, owner_user_id, plan, paid_shop_seats)
  values (trim(p_name), uid, coalesce(plan_name, 'none'), coalesce(seats, 1))
  returning id into org_id;

  insert into public.charity_shops (organisation_id, name, town)
  values (org_id, trim(p_shop_name), nullif(trim(coalesce(p_town, '')), ''));

  insert into public.charity_memberships (
    organisation_id, shop_id, user_id, email, role, status
  )
  values (org_id, null, uid, coalesce(em, ''), 'chain_admin', 'active');

  return org_id;
end;
$$;

comment on function public.charity_create_organisation(text, text, text) is
  'Creates a charity, its first shop, and a chain_admin membership for auth.uid(). Copies a charity plan from profiles when one is already paid.';

create or replace function public.charity_accept_my_invites()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  em text;
  n integer;
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;
  select lower(email) into em from auth.users where id = uid;
  if em is null or position('@' in em) < 2 then
    return 0;
  end if;

  update public.charity_memberships
  set user_id = uid,
      status = 'active'
  where status = 'invited'
    and user_id is null
    and email = em;

  get diagnostics n = row_count;
  return n;
end;
$$;

comment on function public.charity_accept_my_invites() is
  'Links invited memberships whose email matches auth.users.email for the signed-in user.';

create or replace function public.charity_public_impact()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'items_priced', (select count(*)::bigint from public.charity_priced_items),
    'shops', (select count(*)::bigint from public.charity_shops)
  );
$$;

comment on function public.charity_public_impact() is
  'Public aggregate only: priced-item count and shop count. No prices, names, or photos. Takings are omitted so a single shop cannot be identified from the landing page.';

revoke all on function public.charity_organisations_guard() from public;
revoke all on function public.charity_enforce_shop_limit() from public;
revoke all on function public.charity_memberships_guard() from public;
revoke all on function public.charity_one_admin_org() from public;
revoke all on function public.charity_create_organisation(text, text, text) from public;
revoke all on function public.charity_accept_my_invites() from public;
revoke all on function public.charity_public_impact() from public;

grant execute on function public.charity_create_organisation(text, text, text) to authenticated;
grant execute on function public.charity_accept_my_invites() to authenticated;
grant execute on function public.charity_public_impact() to anon, authenticated;

-- ── RLS ──────────────────────────────────────────────────────────────────────

alter table public.charity_organisations enable row level security;
alter table public.charity_shops enable row level security;
alter table public.charity_memberships enable row level security;
alter table public.charity_pricing_sessions enable row level security;
alter table public.charity_priced_items enable row level security;

revoke all on table public.charity_organisations from public, anon;
revoke all on table public.charity_shops from public, anon;
revoke all on table public.charity_memberships from public, anon;
revoke all on table public.charity_pricing_sessions from public, anon;
revoke all on table public.charity_priced_items from public, anon;

grant select, insert, update on table public.charity_organisations to authenticated;
grant select, insert, update, delete on table public.charity_shops to authenticated;
grant select, insert, update, delete on table public.charity_memberships to authenticated;
grant select, insert, update, delete on table public.charity_pricing_sessions to authenticated;
grant select, insert, update, delete on table public.charity_priced_items to authenticated;

grant all on table public.charity_organisations to service_role;
grant all on table public.charity_shops to service_role;
grant all on table public.charity_memberships to service_role;
grant all on table public.charity_pricing_sessions to service_role;
grant all on table public.charity_priced_items to service_role;

drop policy if exists charity_organisations_select on public.charity_organisations;
create policy charity_organisations_select
  on public.charity_organisations
  for select
  to authenticated
  using (private.charity_is_org_member(id) or owner_user_id = (select auth.uid()));

drop policy if exists charity_organisations_insert on public.charity_organisations;
create policy charity_organisations_insert
  on public.charity_organisations
  for insert
  to authenticated
  with check (
    owner_user_id = (select auth.uid())
    and plan = 'none'
    and paid_shop_seats = 1
    and stripe_customer_id is null
    and stripe_subscription_id is null
  );

drop policy if exists charity_organisations_update on public.charity_organisations;
create policy charity_organisations_update
  on public.charity_organisations
  for update
  to authenticated
  using (private.charity_is_chain_admin(id))
  with check (private.charity_is_chain_admin(id));

drop policy if exists charity_shops_select on public.charity_shops;
create policy charity_shops_select
  on public.charity_shops
  for select
  to authenticated
  using (private.charity_can_access_shop(id));

drop policy if exists charity_shops_insert on public.charity_shops;
create policy charity_shops_insert
  on public.charity_shops
  for insert
  to authenticated
  with check (private.charity_is_chain_admin(organisation_id));

drop policy if exists charity_shops_update on public.charity_shops;
create policy charity_shops_update
  on public.charity_shops
  for update
  to authenticated
  using (private.charity_can_manage_shop(id))
  with check (private.charity_can_manage_shop(id));

drop policy if exists charity_shops_delete on public.charity_shops;
create policy charity_shops_delete
  on public.charity_shops
  for delete
  to authenticated
  using (private.charity_is_chain_admin(organisation_id));

drop policy if exists charity_memberships_select on public.charity_memberships;
create policy charity_memberships_select
  on public.charity_memberships
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or private.charity_can_see_membership(organisation_id, shop_id)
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
        private.charity_is_chain_admin(organisation_id)
        and role in ('chain_admin', 'shop_manager', 'volunteer')
      )
      or (
        role in ('volunteer', 'shop_manager')
        and shop_id is not null
        and private.charity_can_manage_shop(shop_id)
      )
    )
  );

drop policy if exists charity_memberships_update on public.charity_memberships;
create policy charity_memberships_update
  on public.charity_memberships
  for update
  to authenticated
  using (
    private.charity_is_chain_admin(organisation_id)
    or (
      role in ('volunteer', 'shop_manager')
      and shop_id is not null
      and private.charity_can_manage_shop(shop_id)
    )
  )
  with check (
    private.charity_is_chain_admin(organisation_id)
    or (
      role in ('volunteer', 'shop_manager')
      and shop_id is not null
      and private.charity_can_manage_shop(shop_id)
    )
  );

drop policy if exists charity_memberships_delete on public.charity_memberships;
create policy charity_memberships_delete
  on public.charity_memberships
  for delete
  to authenticated
  using (
    private.charity_is_chain_admin(organisation_id)
    or (
      status = 'invited'
      and role = 'volunteer'
      and shop_id is not null
      and private.charity_can_manage_shop(shop_id)
    )
  );

drop policy if exists charity_sessions_select on public.charity_pricing_sessions;
create policy charity_sessions_select
  on public.charity_pricing_sessions
  for select
  to authenticated
  using (private.charity_can_access_shop(shop_id));

drop policy if exists charity_sessions_insert on public.charity_pricing_sessions;
create policy charity_sessions_insert
  on public.charity_pricing_sessions
  for insert
  to authenticated
  with check (
    started_by = (select auth.uid())
    and private.charity_can_access_shop(shop_id)
    and exists (
      select 1
      from public.charity_shops s
      where s.id = shop_id
        and s.organisation_id = charity_pricing_sessions.organisation_id
    )
  );

drop policy if exists charity_sessions_update on public.charity_pricing_sessions;
create policy charity_sessions_update
  on public.charity_pricing_sessions
  for update
  to authenticated
  using (
    started_by = (select auth.uid())
    or private.charity_can_manage_shop(shop_id)
  )
  with check (
    private.charity_can_access_shop(shop_id)
    and exists (
      select 1
      from public.charity_shops s
      where s.id = shop_id
        and s.organisation_id = charity_pricing_sessions.organisation_id
    )
  );

drop policy if exists charity_sessions_delete on public.charity_pricing_sessions;
create policy charity_sessions_delete
  on public.charity_pricing_sessions
  for delete
  to authenticated
  using (private.charity_can_manage_shop(shop_id));

drop policy if exists charity_items_select on public.charity_priced_items;
create policy charity_items_select
  on public.charity_priced_items
  for select
  to authenticated
  using (private.charity_can_access_shop(shop_id));

drop policy if exists charity_items_insert on public.charity_priced_items;
create policy charity_items_insert
  on public.charity_priced_items
  for insert
  to authenticated
  with check (
    priced_by = (select auth.uid())
    and private.charity_can_access_shop(shop_id)
    and exists (
      select 1
      from public.charity_shops s
      where s.id = shop_id
        and s.organisation_id = charity_priced_items.organisation_id
    )
  );

drop policy if exists charity_items_update on public.charity_priced_items;
create policy charity_items_update
  on public.charity_priced_items
  for update
  to authenticated
  using (
    priced_by = (select auth.uid())
    or private.charity_can_manage_shop(shop_id)
  )
  with check (private.charity_can_access_shop(shop_id));

drop policy if exists charity_items_delete on public.charity_priced_items;
create policy charity_items_delete
  on public.charity_priced_items
  for delete
  to authenticated
  using (
    priced_by = (select auth.uid())
    or private.charity_can_manage_shop(shop_id)
  );
