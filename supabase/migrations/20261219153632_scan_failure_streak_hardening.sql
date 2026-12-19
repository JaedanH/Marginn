-- Follow-up to 20261218150000_advisor_security_hardening.
-- That migration revoked EXECUTE by comparing pg_get_function_identity_arguments
-- to 'uuid, text'. Live identity arguments include parameter names
-- ('p_user_id uuid, p_error_message text'), so the (uuid, text) overload stayed
-- executable by PUBLIC, and therefore by anon and authenticated.
--
-- The live scan_failure_streaks table also predates the repo definition: it has
-- first_failure_at / last_failure_at and no window_start / updated_at. The
-- (uuid, integer) function rewritten by the advisor migration reads those
-- missing columns. This file adds them idempotently, rewrites the integer
-- function to match, and locks both overloads to service_role.
--
-- Safe to apply on the live project and on a database built from repo migrations.
-- Does not recreate the (uuid, text) overload.

-- ── table: create the repo shape when missing, then add required columns ────
create table if not exists public.scan_failure_streaks (
  user_id uuid not null primary key references public.profiles (id) on delete cascade,
  failure_count integer not null default 0,
  window_start timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.scan_failure_streaks
  add column if not exists window_start timestamptz;

alter table public.scan_failure_streaks
  add column if not exists updated_at timestamptz;

-- Backfill from the live column names when those columns exist.
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'scan_failure_streaks'
      and column_name = 'first_failure_at'
  ) then
    execute $u$
      update public.scan_failure_streaks
      set window_start = coalesce(window_start, first_failure_at, created_at, timezone('utc', now()))
      where window_start is null
    $u$;
  else
    update public.scan_failure_streaks
    set window_start = coalesce(window_start, timezone('utc', now()))
    where window_start is null;
  end if;

  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'scan_failure_streaks'
      and column_name = 'last_failure_at'
  ) then
    execute $u$
      update public.scan_failure_streaks
      set updated_at = coalesce(updated_at, last_failure_at, created_at, timezone('utc', now()))
      where updated_at is null
    $u$;
  else
    update public.scan_failure_streaks
    set updated_at = coalesce(updated_at, timezone('utc', now()))
    where updated_at is null;
  end if;
end $$;

alter table public.scan_failure_streaks
  alter column window_start set default timezone('utc', now());

alter table public.scan_failure_streaks
  alter column updated_at set default timezone('utc', now());

alter table public.scan_failure_streaks
  alter column window_start set not null;

alter table public.scan_failure_streaks
  alter column updated_at set not null;

-- One streak row per user. Skip when duplicates exist so a live apply cannot fail.
do $$
begin
  if not exists (
    select 1
    from public.scan_failure_streaks
    where user_id is not null
    group by user_id
    having count(*) > 1
  ) then
    execute 'create unique index if not exists scan_failure_streaks_user_id_uidx on public.scan_failure_streaks (user_id)';
  end if;
end $$;

alter table public.scan_failure_streaks enable row level security;

revoke all on table public.scan_failure_streaks from public;
revoke all on table public.scan_failure_streaks from anon, authenticated;
grant select, insert, update, delete on table public.scan_failure_streaks to service_role;

comment on table public.scan_failure_streaks is
  'Rolling window counter of analyse-item hard failures per user; updated from Edge only.';

-- ── integer RPC used by analyse-item (service_role) ─────────────────────────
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

  select * into v_row
  from public.scan_failure_streaks
  where user_id = p_user_id
  order by updated_at desc nulls last
  limit 1
  for update;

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

comment on function public.scan_failure_streak_record(uuid, integer) is
  'Increments rolling-window failure count for analyse-item alerts; service_role only.';

-- ── live (uuid, text) overload: match by regprocedure, do not recreate ──────
do $$
declare
  fn regprocedure;
begin
  fn := to_regprocedure('public.scan_failure_streak_record(uuid, text)');
  if fn is not null then
    execute 'revoke all on function public.scan_failure_streak_record(uuid, text) from public, anon, authenticated';
    execute 'grant execute on function public.scan_failure_streak_record(uuid, text) to service_role';
    execute 'alter function public.scan_failure_streak_record(uuid, text) set search_path = public';
  end if;
end $$;
