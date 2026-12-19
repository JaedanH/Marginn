-- Advisor hardening for the charity listing tables and the signed-in RPCs.
-- Does not run against the live project by itself. Apply it from this migration.
--
-- Left out on purpose:
--   leaked-password protection (Auth dashboard setting)
--   auth.uid() initplans and duplicate policies on older tables (scans, referrals, …)
--   duplicate profiles referral index, unused indexes, and older unindexed foreign keys
--   service-role-only tables that already have RLS and no policies

-- ── charity_settle_reservations: cron and the definer owner only ─────────────
-- anon kept EXECUTE from Supabase default privileges after the earlier
-- "revoke from public". Authenticated was granted on purpose and can expire
-- holds. pg_cron runs as postgres. Reservation and browse RPCs are security
-- definer and call this function as their owner (postgres), not as the visitor.

revoke all on function public.charity_settle_reservations() from public, anon, authenticated;
grant execute on function public.charity_settle_reservations() to postgres, service_role;

-- ── anon cannot call signed-in RPCs ─────────────────────────────────────────
-- Each of these already checks auth.uid() or shop access. Revoking anon is
-- defence in depth. authenticated keeps EXECUTE.

revoke execute on function public.charity_reserve_item(uuid) from anon;
revoke execute on function public.charity_collect_reservation(uuid, text) from anon;
revoke execute on function public.charity_walk_in_sale(uuid) from anon;
revoke execute on function public.charity_mark_reservation_pulled(uuid) from anon;
revoke execute on function public.charity_till_check(uuid) from anon;
revoke execute on function public.charity_accept_my_invites() from anon;
revoke execute on function public.charity_create_organisation(text, text, text) from anon;
revoke execute on function public.charity_ebay_connection(uuid) from anon;
revoke execute on function public.charity_reserve_marketplace_listing(uuid) from anon;

-- Trigger functions are not API endpoints. Postgres still fires them.
revoke all on function public.award_referral_scans() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.charity_enforce_shop_limit() from public, anon, authenticated;
revoke all on function public.charity_one_admin_org() from public, anon, authenticated;

-- Public rail, share links, and referral lookup stay callable without a session.
-- The app calls these from signed-out pages: charity_browse_items (public rail),
-- charity_public_impact (landing strip), get_scan_by_share_token (share page),
-- profile_id_for_referral_code (signup). charity_browse_marketplace and
-- charity_area_insights are the other two aggregate/public reads.
grant execute on function public.charity_browse_items(text, text, text, text, text, numeric, numeric, uuid, integer) to anon, authenticated;
grant execute on function public.charity_browse_marketplace() to anon, authenticated;
grant execute on function public.charity_public_impact() to anon, authenticated;
grant execute on function public.charity_area_insights() to anon, authenticated;
grant execute on function public.get_scan_by_share_token(uuid) to anon, authenticated;
grant execute on function public.profile_id_for_referral_code(text) to anon, authenticated;

-- ── scan failure streaks: service role only, and only for that role ─────────
create or replace function public.scan_failure_streak_record(
  p_user_id uuid,
  p_window_minutes integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.scan_failure_streaks%rowtype;
  v_win interval;
  v_lim integer;
begin
  -- Edge functions call this with the service role. A signed-in user must not
  -- be able to increment someone else's streak by passing their id.
  if coalesce(auth.role(), '') <> 'service_role'
     and session_user not in ('postgres', 'supabase_admin', 'service_role') then
    raise exception 'scan failures are recorded by the scan service';
  end if;

  if p_user_id is null then
    return jsonb_build_object('count', 0, 'error', 'missing_user');
  end if;

  v_lim := greatest(1, coalesce(nullif(p_window_minutes, 0), 15));
  v_win := make_interval(mins => v_lim);

  select * into v_row from public.scan_failure_streaks where user_id = p_user_id for update;

  if not found then
    insert into public.scan_failure_streaks (user_id, failure_count, window_start, updated_at)
    values (p_user_id, 1, timezone('utc', now()), timezone('utc', now()));
    return jsonb_build_object('count', 1);
  end if;

  if v_row.window_start < timezone('utc', now()) - v_win then
    update public.scan_failure_streaks
    set failure_count = 1,
        window_start = timezone('utc', now()),
        updated_at = timezone('utc', now())
    where user_id = p_user_id;
    return jsonb_build_object('count', 1, 'reset', true);
  end if;

  update public.scan_failure_streaks
  set failure_count = v_row.failure_count + 1,
      updated_at = timezone('utc', now())
  where user_id = p_user_id;

  return jsonb_build_object('count', v_row.failure_count + 1);
end;
$$;

revoke all on function public.scan_failure_streak_record(uuid, integer) from public, anon, authenticated;
grant execute on function public.scan_failure_streak_record(uuid, integer) to service_role;

-- Live projects may still have an older (uuid, text) overload that is not in
-- this repo. Lock it down when it is there. Do not recreate it.
do $$
declare
  fn oid;
begin
  select p.oid into fn
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'scan_failure_streak_record'
    and pg_get_function_identity_arguments(p.oid) = 'uuid, text';
  if fn is not null then
    execute 'revoke all on function public.scan_failure_streak_record(uuid, text) from public, anon, authenticated';
    execute 'alter function public.scan_failure_streak_record(uuid, text) set search_path = public';
  end if;
end $$;

-- ── pin search_path on the functions the advisor listed ─────────────────────
do $$
declare
  fn record;
begin
  for fn in
    select n.nspname as schema_name,
           p.proname as function_name,
           pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname, p.proname) in (
      ('public', 'assign_referral_code_on_insert'),
      ('public', 'generate_referral_code'),
      ('public', 'reset_monthly_scans'),
      ('public', 'check_scan_limit'),
      ('public', 'scan_failure_streak_record'),
      ('public', 'profile_id_for_referral_code'),
      ('private', 'charity_reject_mutation')
    )
  loop
    execute format(
      'alter function %I.%I(%s) set search_path = public',
      fn.schema_name,
      fn.function_name,
      fn.args
    );
  end loop;
end $$;

-- ── table privileges: drop truncate and deletes the app does not use ────────
-- Authenticated received TRUNCATE (and extra DELETE) from default privileges.
-- TRUNCATE ignores RLS and skips the append-only row triggers.
-- The app deletes selling strategies, listing exports, and regions.
-- Workflow listings, price events, delist log, channel connections, the audit
-- log, and Gift Aid rows are not deleted by the app.

revoke truncate on table
  public.charity_selling_strategies,
  public.charity_workflow_listings,
  public.charity_listing_exports,
  public.charity_regions,
  public.charity_listing_price_events,
  public.charity_listing_delist_log,
  public.charity_channel_connections,
  public.charity_audit_log,
  public.charity_gift_aid_donors,
  public.charity_gift_aid_sales
from anon, authenticated;

revoke delete on table
  public.charity_workflow_listings,
  public.charity_listing_price_events,
  public.charity_listing_delist_log,
  public.charity_channel_connections,
  public.charity_audit_log,
  public.charity_gift_aid_donors,
  public.charity_gift_aid_sales
from anon, authenticated;

-- ── selling strategies: trustees cannot write; builtins stay presets ────────
-- The shop screen inserts the three shared presets (builtin = true) the first
-- time a writer opens listings. A blanket "builtin = false" check would stop
-- that seed. Members still cannot mark a strategy they wrote as built-in.

create or replace function private.charity_selling_strategy_is_preset(
  p_kind text,
  p_name text,
  p_reprice integer,
  p_relist integer,
  p_step numeric,
  p_notes text
)
returns boolean
language sql
immutable
set search_path = public
as $$
  select case p_kind
    when 'bin_gtc' then
      p_name = 'Buy It Now GTC'
      and p_reprice is null
      and p_relist is null
      and p_step is null
      and p_notes = 'Fixed price, Good ''Til Cancelled. The listing stays up until it sells or you end it.'
    when 'reprice_relist' then
      p_name = 'Reprice and relist'
      and p_reprice = 7
      and p_relist = 30
      and p_step = 10
      and p_notes = 'Reduce the price every 7 days, never below the floor price, and relist every 30 days on eBay, Shopify, and Etsy when those official APIs are connected. Partner marketplaces stay assisted.'
    when 'custom' then
      p_name = 'Custom'
      and p_reprice is null
      and p_relist is null
      and p_step is null
      and p_notes = 'Write the selling plan in the notes. Marginn stores it on the listing and does not run it automatically.'
    else false
  end;
$$;

revoke all on function private.charity_selling_strategy_is_preset(text, text, integer, integer, numeric, text) from public, anon, authenticated;

-- Security definer so the insert still runs after EXECUTE on the preset check
-- is revoked from authenticated. The trigger only reads NEW and OLD.
create or replace function private.charity_selling_strategies_guard_builtin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.builtin and not private.charity_selling_strategy_is_preset(
      new.kind, new.name, new.reprice_every_days, new.relist_every_days, new.price_step_pct, new.notes
    ) then
      raise exception 'built-in presets are the shared shop plans';
    end if;
  elsif new.builtin is distinct from old.builtin then
    raise exception 'a strategy cannot be marked built-in after it is saved';
  end if;
  return new;
end;
$$;

revoke all on function private.charity_selling_strategies_guard_builtin() from public, anon, authenticated;

drop trigger if exists charity_selling_strategies_guard_builtin on public.charity_selling_strategies;
create trigger charity_selling_strategies_guard_builtin
  before insert or update on public.charity_selling_strategies
  for each row execute function private.charity_selling_strategies_guard_builtin();

drop policy if exists charity_selling_strategies_no_trustee_insert on public.charity_selling_strategies;
create policy charity_selling_strategies_no_trustee_insert
  on public.charity_selling_strategies
  as restrictive
  for insert
  to authenticated
  with check ((select private.charity_can_write_org(organisation_id)));

drop policy if exists charity_selling_strategies_no_trustee_update on public.charity_selling_strategies;
create policy charity_selling_strategies_no_trustee_update
  on public.charity_selling_strategies
  as restrictive
  for update
  to authenticated
  using ((select private.charity_can_write_org(organisation_id)))
  with check ((select private.charity_can_write_org(organisation_id)));

drop policy if exists charity_selling_strategies_no_trustee_delete on public.charity_selling_strategies;
create policy charity_selling_strategies_no_trustee_delete
  on public.charity_selling_strategies
  as restrictive
  for delete
  to authenticated
  using ((select private.charity_can_write_org(organisation_id)));

-- ── listing exports: trustees cannot delete ─────────────────────────────────
drop policy if exists charity_listing_exports_no_trustee_delete on public.charity_listing_exports;
create policy charity_listing_exports_no_trustee_delete
  on public.charity_listing_exports
  as restrictive
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.charity_workflow_listings l
      where l.id = charity_listing_exports.listing_id
        and (select private.charity_can_write_org(l.organisation_id))
    )
  );

-- ── split FOR ALL policies so SELECT is not evaluated twice ────────────────
drop policy if exists charity_regions_write on public.charity_regions;
create policy charity_regions_insert
  on public.charity_regions
  for insert
  to authenticated
  with check ((select private.charity_is_chain_admin(organisation_id)));
create policy charity_regions_update
  on public.charity_regions
  for update
  to authenticated
  using ((select private.charity_is_chain_admin(organisation_id)))
  with check ((select private.charity_is_chain_admin(organisation_id)));
create policy charity_regions_delete
  on public.charity_regions
  for delete
  to authenticated
  using ((select private.charity_is_chain_admin(organisation_id)));

drop policy if exists charity_channel_connections_write on public.charity_channel_connections;
create policy charity_channel_connections_insert
  on public.charity_channel_connections
  for insert
  to authenticated
  with check ((select private.charity_is_chain_admin(organisation_id)));
create policy charity_channel_connections_update
  on public.charity_channel_connections
  for update
  to authenticated
  using ((select private.charity_is_chain_admin(organisation_id)))
  with check ((select private.charity_is_chain_admin(organisation_id)));

drop policy if exists charity_gift_aid_sales_write on public.charity_gift_aid_sales;
create policy charity_gift_aid_sales_insert
  on public.charity_gift_aid_sales
  for insert
  to authenticated
  with check (
    (select private.charity_can_manage_shop(shop_id))
    and organisation_id = (select s.organisation_id from public.charity_shops s where s.id = shop_id)
  );
create policy charity_gift_aid_sales_update
  on public.charity_gift_aid_sales
  for update
  to authenticated
  using ((select private.charity_can_manage_shop(shop_id)))
  with check (
    (select private.charity_can_manage_shop(shop_id))
    and organisation_id = (select s.organisation_id from public.charity_shops s where s.id = shop_id)
  );

-- ── Gift Aid donor privacy ───────────────────────────────────────────────────
-- Names and addresses: staff of that donor's shop, plus chain_admin and
-- hq_admin (the roles that file the HMRC claim). Volunteers of another shop,
-- regional managers, and read-only trustees do not see them.
-- charity_gift_aid_sales has no name or address columns. A join or embed still
-- has to pass this donor policy, so the sale row cannot reveal the donor.
-- There is no Gift Aid view and no RPC that returns donor rows.

create or replace function private.charity_can_read_gift_aid_donor(p_org uuid, p_shop uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    (select private.charity_is_chain_admin(p_org))
    or (
      p_shop is not null
      and exists (
        select 1
        from public.charity_memberships m
        where m.user_id = (select auth.uid())
          and m.status = 'active'
          and m.organisation_id = p_org
          and m.shop_id = p_shop
          and m.role in ('shop_manager', 'volunteer')
      )
    );
$$;

create or replace function private.charity_can_write_gift_aid_donor(p_org uuid, p_shop uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    (
      (select private.charity_is_chain_admin(p_org))
      or (
        p_shop is not null
        and exists (
          select 1
          from public.charity_memberships m
          where m.user_id = (select auth.uid())
            and m.status = 'active'
            and m.role = 'shop_manager'
            and m.shop_id = p_shop
            and m.organisation_id = p_org
        )
      )
    )
    and (
      p_shop is null
      or p_org = (select s.organisation_id from public.charity_shops s where s.id = p_shop)
    );
$$;

revoke all on function private.charity_can_read_gift_aid_donor(uuid, uuid) from public, anon;
revoke all on function private.charity_can_write_gift_aid_donor(uuid, uuid) from public, anon;
grant execute on function private.charity_can_read_gift_aid_donor(uuid, uuid) to authenticated, service_role;
grant execute on function private.charity_can_write_gift_aid_donor(uuid, uuid) to authenticated, service_role;

drop policy if exists charity_gift_aid_donors_select on public.charity_gift_aid_donors;
create policy charity_gift_aid_donors_select
  on public.charity_gift_aid_donors
  for select
  to authenticated
  using ((select private.charity_can_read_gift_aid_donor(organisation_id, shop_id)));

drop policy if exists charity_gift_aid_donors_write on public.charity_gift_aid_donors;
create policy charity_gift_aid_donors_insert
  on public.charity_gift_aid_donors
  for insert
  to authenticated
  with check ((select private.charity_can_write_gift_aid_donor(organisation_id, shop_id)));
create policy charity_gift_aid_donors_update
  on public.charity_gift_aid_donors
  for update
  to authenticated
  using ((select private.charity_can_write_gift_aid_donor(organisation_id, shop_id)))
  with check ((select private.charity_can_write_gift_aid_donor(organisation_id, shop_id)));

comment on policy charity_gift_aid_donors_select on public.charity_gift_aid_donors is
  'Shop staff see donors of their own shop. chain_admin and hq_admin see the organisation for the HMRC claim. Other shops'' volunteers do not.';

-- ── audit log: actor comes from the session, not the client ─────────────────
alter table public.charity_audit_log
  add column if not exists actor_user_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'charity_audit_log_actor_user_id_fkey'
  ) then
    alter table public.charity_audit_log
      add constraint charity_audit_log_actor_user_id_fkey
      foreign key (actor_user_id) references auth.users (id) on delete set null;
  end if;
end $$;

alter table public.charity_audit_log
  alter column actor_user_id set default auth.uid();

comment on column public.charity_audit_log.actor_user_id is
  'Signed-in member. The insert trigger overwrites any client value with auth.uid().';

comment on column public.charity_audit_log.actor_name is
  'Set by the insert trigger from the member profile or membership. Client text is ignored.';

create or replace function private.charity_audit_stamp_actor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  stamped text;
begin
  if uid is null then
    raise exception 'audit entries record the signed-in member';
  end if;

  new.actor_user_id := uid;

  select left(coalesce(
    nullif(trim(p.full_name), ''),
    nullif(trim(m.email), ''),
    nullif(trim(p.email), ''),
    'Signed-in member'
  ), 80)
  into stamped
  from public.profiles p
  left join lateral (
    select me.email
    from public.charity_memberships me
    where me.user_id = uid
      and me.status = 'active'
      and me.organisation_id = new.organisation_id
    order by case
      when new.shop_id is not null and me.shop_id = new.shop_id then 0
      when me.role in ('chain_admin', 'hq_admin') then 1
      else 2
    end
    limit 1
  ) m on true
  where p.id = uid;

  new.actor_name := coalesce(stamped, 'Signed-in member');
  return new;
end;
$$;

revoke all on function private.charity_audit_stamp_actor() from public, anon, authenticated;

drop trigger if exists charity_audit_log_stamp_actor on public.charity_audit_log;
create trigger charity_audit_log_stamp_actor
  before insert on public.charity_audit_log
  for each row execute function private.charity_audit_stamp_actor();

-- Clients may insert the event. They may not choose the actor columns.
revoke insert on table public.charity_audit_log from authenticated;
grant insert (
  organisation_id,
  shop_id,
  action,
  subject,
  detail
) on table public.charity_audit_log to authenticated;

create index if not exists charity_audit_log_actor_idx
  on public.charity_audit_log (actor_user_id)
  where actor_user_id is not null;

-- ── foreign keys added with the listing tables ──────────────────────────────
create index if not exists charity_workflow_listings_approved_by_idx
  on public.charity_workflow_listings (approved_by)
  where approved_by is not null;

create index if not exists charity_gift_aid_donors_shop_idx
  on public.charity_gift_aid_donors (shop_id)
  where shop_id is not null;

create index if not exists charity_gift_aid_sales_organisation_idx
  on public.charity_gift_aid_sales (organisation_id);

create index if not exists charity_gift_aid_sales_listing_idx
  on public.charity_gift_aid_sales (listing_id)
  where listing_id is not null;

create index if not exists charity_memberships_region_idx
  on public.charity_memberships (region_id)
  where region_id is not null;
