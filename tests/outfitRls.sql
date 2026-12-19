-- Local RLS harness for outfit builder. Not applied to the live project.
-- Creates a throwaway schema stub, applies the outfit migration, then checks policies.

\set ON_ERROR_STOP on

drop database if exists marginn_outfit_rls;
create database marginn_outfit_rls;
\connect marginn_outfit_rls

create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end
$$;

grant anon, authenticated, service_role to postgres;

create schema if not exists auth;
create schema if not exists private;

create table auth.users (
  id uuid primary key
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create table public.charity_organisations (
  id uuid primary key,
  name text not null
);

create table public.charity_shops (
  id uuid primary key,
  organisation_id uuid not null references public.charity_organisations (id),
  name text not null,
  town text
);

create table public.charity_memberships (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  shop_id uuid,
  user_id uuid,
  role text not null,
  status text not null
);

create table public.charity_workflow_listings (
  id uuid primary key,
  organisation_id uuid not null,
  shop_id uuid not null,
  title text not null,
  price_gbp numeric(8, 2) not null,
  workflow_status text not null default 'active',
  updated_at timestamptz not null default timezone('utc', now())
);

create or replace function private.charity_can_access_shop(p_shop uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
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

grant usage on schema private to authenticated, service_role;
grant execute on function private.charity_can_access_shop(uuid) to authenticated, service_role;
grant select on table public.charity_organisations, public.charity_shops, public.charity_memberships to authenticated;
grant select, update on table public.charity_workflow_listings to authenticated;

-- Minimal reserve stubs so the outfit migration functions can be created.
create or replace function public.charity_reserve_item(p_item uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in to reserve';
  end if;
  return jsonb_build_object('item_id', p_item, 'status', 'reserved_grace');
end;
$$;

create or replace function public.charity_reserve_marketplace_listing(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to reserve';
  end if;
  return '123456';
end;
$$;

\i supabase/migrations/20261219150000_outfit_builder.sql

-- Seed
insert into auth.users (id) values
  ('11111111-1111-1111-1111-111111111111'),
  ('22222222-2222-2222-2222-222222222222'),
  ('33333333-3333-3333-3333-333333333333');

insert into public.charity_organisations (id, name) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Harbour Trust'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Eastgate Trust');

insert into public.charity_shops (id, organisation_id, name, town) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Harbourside', 'Bristol'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Eastgate', 'Leeds');

insert into public.charity_memberships (organisation_id, shop_id, user_id, role, status) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '11111111-1111-1111-1111-111111111111', 'shop_manager', 'active'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1', '33333333-3333-3333-3333-333333333333', 'shop_manager', 'active');

insert into public.charity_workflow_listings (id, organisation_id, shop_id, title, price_gbp, workflow_status) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa01', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Oxford shirt', 18, 'active'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa02', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '501 jeans', 22, 'active');

-- Owner can save an outfit. Another shopper cannot read it.
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);

insert into public.shopper_outfits (id, owner_user_id, title, share_token)
values (
  'cccccccc-cccc-cccc-cccc-cccccccccccc',
  '22222222-2222-2222-2222-222222222222',
  'Weekend look',
  'sharetokenoutfit01'
);

insert into public.shopper_outfit_items (outfit_id, slot, source, item_id)
values (
  'cccccccc-cccc-cccc-cccc-cccccccccccc',
  'top',
  'rail',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa01'
);

do $$
declare
  n integer;
begin
  select count(*) into n from public.shopper_outfits;
  if n <> 1 then
    raise exception 'owner should see their outfit, got %', n;
  end if;
end
$$;

select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);

do $$
declare
  n integer;
begin
  select count(*) into n from public.shopper_outfits;
  if n <> 0 then
    raise exception 'another user must not read a shopper outfit, got %', n;
  end if;
end
$$;

reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);

do $$
begin
  begin
    perform count(*) from public.shopper_outfits;
    raise exception 'anon should not select shopper outfits';
  exception
    when insufficient_privilege then
      null;
  end;
end
$$;

-- Shop staff can write a bundle for their shop. The other shop cannot read it.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);

insert into public.charity_outfit_bundles (
  id, organisation_id, shop_id, title, sum_of_parts_gbp, bundle_price_gbp, status
) values (
  'dddddddd-dddd-dddd-dddd-dddddddddddd',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',
  'Shop look',
  40,
  36,
  'draft'
);

insert into public.charity_outfit_bundle_items (bundle_id, listing_id, slot) values
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa01', 'top'),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa02', 'bottom');

select public.charity_publish_outfit_bundle('dddddddd-dddd-dddd-dddd-dddddddddddd');

select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false);

do $$
declare
  n integer;
begin
  select count(*) into n from public.charity_outfit_bundles;
  if n <> 0 then
    raise exception 'another shop must not read this bundle, got %', n;
  end if;
end
$$;

reset role;
set role anon;

do $$
begin
  begin
    perform count(*) from public.charity_outfit_bundles;
    raise exception 'anon should not select bundle rows directly';
  exception
    when insufficient_privilege then
      null;
  end;
end
$$;

do $$
declare
  n integer;
begin
  select count(*) into n from public.charity_browse_outfit_bundles();
  if n <> 1 then
    raise exception 'public browse should return the published bundle, got %', n;
  end if;
end
$$;

-- Component sold separately unpublishes the bundle.
reset role;
update public.charity_workflow_listings
set workflow_status = 'sold'
where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa02';

do $$
declare
  st text;
  reason text;
begin
  select status, attention_reason into st, reason
  from public.charity_outfit_bundles
  where id = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  if st <> 'unpublished' then
    raise exception 'bundle should unpublish when a component sells, got %', st;
  end if;
  if reason is null then
    raise exception 'bundle should be flagged for attention';
  end if;
end
$$;

select 'outfit rls ok' as result;
