-- Outfit builder: shopper outfits and charity-shop outfit bundles.
--
-- NOT applied to the live project by the app or by this change.
-- Run it yourself in Supabase after the charity shop and listing workflow migrations.
-- Shopper outfits are owner-scoped. Shop bundles follow existing shop RBAC.
-- Public readers see published bundles only, through a browse function.

-- ── shopper outfits ──────────────────────────────────────────────────────────

create table if not exists public.shopper_outfits (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  share_token text not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint shopper_outfits_title_len check (char_length(trim(title)) between 2 and 80),
  constraint shopper_outfits_share_token_len check (char_length(share_token) between 16 and 64),
  constraint shopper_outfits_share_token_uidx unique (share_token)
);

comment on table public.shopper_outfits is
  'A shopper or reseller outfit built from charity-shop stock. Only the owner can read or write the row. Sharing uses shopper_outfit_by_share.';

create index if not exists shopper_outfits_owner_idx
  on public.shopper_outfits (owner_user_id, updated_at desc);

create table if not exists public.shopper_outfit_items (
  id uuid primary key default gen_random_uuid(),
  outfit_id uuid not null references public.shopper_outfits (id) on delete cascade,
  slot text not null,
  source text not null,
  item_id uuid not null,
  sort_order integer not null default 0,
  constraint shopper_outfit_items_slot_check check (
    slot in ('top', 'bottom', 'shoes', 'outerwear', 'accessory')
  ),
  constraint shopper_outfit_items_source_check check (
    source in ('rail', 'listing', 'bundle')
  ),
  constraint shopper_outfit_items_slot_uidx unique (outfit_id, slot)
);

comment on table public.shopper_outfit_items is
  'One piece per outfit slot. item_id is a rail item, marketplace listing, or published shop bundle.';

create index if not exists shopper_outfit_items_outfit_idx
  on public.shopper_outfit_items (outfit_id, sort_order);

create index if not exists shopper_outfit_items_item_idx
  on public.shopper_outfit_items (source, item_id);

-- ── shop outfit bundles ──────────────────────────────────────────────────────

alter table public.charity_workflow_listings
  add column if not exists held_by_bundle_id uuid;

comment on column public.charity_workflow_listings.held_by_bundle_id is
  'Set while a published outfit bundle holds this listing. Cleared when the bundle is unpublished or a component sells separately.';

create table if not exists public.charity_outfit_bundles (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.charity_organisations (id) on delete cascade,
  shop_id uuid not null references public.charity_shops (id) on delete cascade,
  title text not null,
  description text not null default '',
  sum_of_parts_gbp numeric(8, 2) not null,
  bundle_price_gbp numeric(8, 2) not null,
  cover_photo_urls text[] not null default '{}',
  status text not null default 'draft',
  attention_reason text,
  collection_code text not null default '',
  created_by uuid references auth.users (id) on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint charity_outfit_bundles_title_len check (char_length(trim(title)) between 2 and 80),
  constraint charity_outfit_bundles_description_len check (char_length(description) <= 4000),
  constraint charity_outfit_bundles_price_check check (
    sum_of_parts_gbp > 0
    and bundle_price_gbp > 0
    and bundle_price_gbp <= sum_of_parts_gbp
    and bundle_price_gbp <= 5000
  ),
  constraint charity_outfit_bundles_status_check check (
    status in ('draft', 'published', 'unpublished', 'reserved', 'sold')
  ),
  constraint charity_outfit_bundles_attention_len check (
    attention_reason is null or char_length(trim(attention_reason)) between 2 and 240
  )
);

comment on table public.charity_outfit_bundles is
  'A shop-styled outfit of that shop''s listings, with a bundle price at or below the sum of parts. Published rows appear on the Marginn marketplace.';

create index if not exists charity_outfit_bundles_shop_idx
  on public.charity_outfit_bundles (shop_id, updated_at desc);

create index if not exists charity_outfit_bundles_org_idx
  on public.charity_outfit_bundles (organisation_id);

create index if not exists charity_outfit_bundles_created_by_idx
  on public.charity_outfit_bundles (created_by)
  where created_by is not null;

create index if not exists charity_outfit_bundles_published_idx
  on public.charity_outfit_bundles (published_at desc)
  where status = 'published';

create index if not exists charity_outfit_bundles_attention_idx
  on public.charity_outfit_bundles (shop_id)
  where attention_reason is not null;

create table if not exists public.charity_outfit_bundle_items (
  id uuid primary key default gen_random_uuid(),
  bundle_id uuid not null references public.charity_outfit_bundles (id) on delete cascade,
  listing_id uuid not null references public.charity_workflow_listings (id) on delete restrict,
  slot text not null,
  sort_order integer not null default 0,
  constraint charity_outfit_bundle_items_slot_check check (
    slot in ('top', 'bottom', 'shoes', 'outerwear', 'accessory')
  ),
  constraint charity_outfit_bundle_items_listing_uidx unique (bundle_id, listing_id),
  constraint charity_outfit_bundle_items_slot_uidx unique (bundle_id, slot)
);

comment on table public.charity_outfit_bundle_items is
  'Component listings in a shop outfit bundle. Selling or reserving the bundle updates every component.';

create index if not exists charity_outfit_bundle_items_bundle_idx
  on public.charity_outfit_bundle_items (bundle_id, sort_order);

create index if not exists charity_outfit_bundle_items_listing_idx
  on public.charity_outfit_bundle_items (listing_id);

create index if not exists charity_workflow_listings_held_bundle_idx
  on public.charity_workflow_listings (held_by_bundle_id)
  where held_by_bundle_id is not null;

alter table public.charity_workflow_listings
  drop constraint if exists charity_workflow_listings_held_bundle_fk;
alter table public.charity_workflow_listings
  add constraint charity_workflow_listings_held_bundle_fk
  foreign key (held_by_bundle_id) references public.charity_outfit_bundles (id) on delete set null;

-- ── grants and RLS ───────────────────────────────────────────────────────────

alter table public.shopper_outfits enable row level security;
alter table public.shopper_outfit_items enable row level security;
alter table public.charity_outfit_bundles enable row level security;
alter table public.charity_outfit_bundle_items enable row level security;

revoke all on table public.shopper_outfits from public, anon;
revoke all on table public.shopper_outfit_items from public, anon;
revoke all on table public.charity_outfit_bundles from public, anon;
revoke all on table public.charity_outfit_bundle_items from public, anon;

grant select, insert, update, delete on table public.shopper_outfits to authenticated;
grant select, insert, update, delete on table public.shopper_outfit_items to authenticated;
grant select, insert, update, delete on table public.charity_outfit_bundles to authenticated;
grant select, insert, update, delete on table public.charity_outfit_bundle_items to authenticated;

grant all on table public.shopper_outfits to service_role;
grant all on table public.shopper_outfit_items to service_role;
grant all on table public.charity_outfit_bundles to service_role;
grant all on table public.charity_outfit_bundle_items to service_role;

drop policy if exists shopper_outfits_select on public.shopper_outfits;
create policy shopper_outfits_select
  on public.shopper_outfits
  for select
  to authenticated
  using ((select auth.uid()) = owner_user_id);

drop policy if exists shopper_outfits_insert on public.shopper_outfits;
create policy shopper_outfits_insert
  on public.shopper_outfits
  for insert
  to authenticated
  with check ((select auth.uid()) = owner_user_id);

drop policy if exists shopper_outfits_update on public.shopper_outfits;
create policy shopper_outfits_update
  on public.shopper_outfits
  for update
  to authenticated
  using ((select auth.uid()) = owner_user_id)
  with check ((select auth.uid()) = owner_user_id);

drop policy if exists shopper_outfits_delete on public.shopper_outfits;
create policy shopper_outfits_delete
  on public.shopper_outfits
  for delete
  to authenticated
  using ((select auth.uid()) = owner_user_id);

drop policy if exists shopper_outfit_items_select on public.shopper_outfit_items;
create policy shopper_outfit_items_select
  on public.shopper_outfit_items
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.shopper_outfits o
      where o.id = outfit_id
        and o.owner_user_id = (select auth.uid())
    )
  );

drop policy if exists shopper_outfit_items_insert on public.shopper_outfit_items;
create policy shopper_outfit_items_insert
  on public.shopper_outfit_items
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.shopper_outfits o
      where o.id = outfit_id
        and o.owner_user_id = (select auth.uid())
    )
  );

drop policy if exists shopper_outfit_items_update on public.shopper_outfit_items;
create policy shopper_outfit_items_update
  on public.shopper_outfit_items
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.shopper_outfits o
      where o.id = outfit_id
        and o.owner_user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1
      from public.shopper_outfits o
      where o.id = outfit_id
        and o.owner_user_id = (select auth.uid())
    )
  );

drop policy if exists shopper_outfit_items_delete on public.shopper_outfit_items;
create policy shopper_outfit_items_delete
  on public.shopper_outfit_items
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.shopper_outfits o
      where o.id = outfit_id
        and o.owner_user_id = (select auth.uid())
    )
  );

drop policy if exists charity_outfit_bundles_select on public.charity_outfit_bundles;
create policy charity_outfit_bundles_select
  on public.charity_outfit_bundles
  for select
  to authenticated
  using ((select private.charity_can_access_shop(shop_id)));

drop policy if exists charity_outfit_bundles_insert on public.charity_outfit_bundles;
create policy charity_outfit_bundles_insert
  on public.charity_outfit_bundles
  for insert
  to authenticated
  with check (
    (select private.charity_can_access_shop(shop_id))
    and organisation_id = (
      select s.organisation_id from public.charity_shops s where s.id = shop_id
    )
  );

drop policy if exists charity_outfit_bundles_update on public.charity_outfit_bundles;
create policy charity_outfit_bundles_update
  on public.charity_outfit_bundles
  for update
  to authenticated
  using ((select private.charity_can_access_shop(shop_id)))
  with check (
    (select private.charity_can_access_shop(shop_id))
    and organisation_id = (
      select s.organisation_id from public.charity_shops s where s.id = shop_id
    )
  );

drop policy if exists charity_outfit_bundles_delete on public.charity_outfit_bundles;
create policy charity_outfit_bundles_delete
  on public.charity_outfit_bundles
  for delete
  to authenticated
  using (
    (select private.charity_can_access_shop(shop_id))
    and status in ('draft', 'unpublished')
  );

drop policy if exists charity_outfit_bundle_items_select on public.charity_outfit_bundle_items;
create policy charity_outfit_bundle_items_select
  on public.charity_outfit_bundle_items
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.charity_outfit_bundles b
      where b.id = bundle_id
        and (select private.charity_can_access_shop(b.shop_id))
    )
  );

drop policy if exists charity_outfit_bundle_items_insert on public.charity_outfit_bundle_items;
create policy charity_outfit_bundle_items_insert
  on public.charity_outfit_bundle_items
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.charity_outfit_bundles b
      join public.charity_workflow_listings l on l.id = listing_id
      where b.id = bundle_id
        and l.shop_id = b.shop_id
        and (select private.charity_can_access_shop(b.shop_id))
    )
  );

drop policy if exists charity_outfit_bundle_items_update on public.charity_outfit_bundle_items;
create policy charity_outfit_bundle_items_update
  on public.charity_outfit_bundle_items
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.charity_outfit_bundles b
      where b.id = bundle_id
        and (select private.charity_can_access_shop(b.shop_id))
    )
  )
  with check (
    exists (
      select 1
      from public.charity_outfit_bundles b
      join public.charity_workflow_listings l on l.id = listing_id
      where b.id = bundle_id
        and l.shop_id = b.shop_id
        and (select private.charity_can_access_shop(b.shop_id))
    )
  );

drop policy if exists charity_outfit_bundle_items_delete on public.charity_outfit_bundle_items;
create policy charity_outfit_bundle_items_delete
  on public.charity_outfit_bundle_items
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.charity_outfit_bundles b
      where b.id = bundle_id
        and (select private.charity_can_access_shop(b.shop_id))
    )
  );

-- ── public browse and share ──────────────────────────────────────────────────

create or replace function public.charity_browse_outfit_bundles()
returns table (
  id uuid,
  title text,
  description text,
  bundle_price_gbp numeric,
  sum_of_parts_gbp numeric,
  cover_photo_urls text[],
  shop_name text,
  town text,
  status text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    b.id,
    b.title,
    b.description,
    b.bundle_price_gbp,
    b.sum_of_parts_gbp,
    b.cover_photo_urls,
    s.name,
    s.town,
    b.status
  from public.charity_outfit_bundles b
  join public.charity_shops s on s.id = b.shop_id
  where b.status = 'published';
$$;

comment on function public.charity_browse_outfit_bundles() is
  'Published shop outfit bundles for the public marketplace. Omits collection codes and attention notes.';

create or replace function public.shopper_outfit_by_share(p_token text)
returns table (
  id uuid,
  title text,
  share_token text,
  slot text,
  source text,
  item_id uuid,
  sort_order integer
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    o.id,
    o.title,
    o.share_token,
    i.slot,
    i.source,
    i.item_id,
    i.sort_order
  from public.shopper_outfits o
  left join public.shopper_outfit_items i on i.outfit_id = o.id
  where o.share_token = p_token
    and char_length(trim(p_token)) between 16 and 64;
$$;

comment on function public.shopper_outfit_by_share(text) is
  'Read a shared shopper outfit by token. Does not list other outfits and does not expose the owner id.';

-- ── shopper reserve-all ──────────────────────────────────────────────────────

create or replace function public.shopper_reserve_outfit(p_outfit uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  piece record;
  holds jsonb := '[]'::jsonb;
  reserved jsonb;
  code text;
begin
  if uid is null then
    raise exception 'Sign in to reserve';
  end if;

  if not exists (
    select 1 from public.shopper_outfits o
    where o.id = p_outfit and o.owner_user_id = uid
  ) then
    raise exception 'Outfit not found';
  end if;

  if not exists (
    select 1 from public.shopper_outfit_items i where i.outfit_id = p_outfit
  ) then
    raise exception 'Add at least one piece before reserving';
  end if;

  for piece in
    select i.slot, i.source, i.item_id
    from public.shopper_outfit_items i
    where i.outfit_id = p_outfit
    order by i.sort_order, i.slot
  loop
    if piece.source = 'rail' then
      reserved := public.charity_reserve_item(piece.item_id);
      holds := holds || jsonb_build_array(jsonb_build_object(
        'slot', piece.slot,
        'source', piece.source,
        'item_id', piece.item_id,
        'hold', reserved
      ));
    elsif piece.source = 'listing' then
      code := public.charity_reserve_marketplace_listing(piece.item_id);
      holds := holds || jsonb_build_array(jsonb_build_object(
        'slot', piece.slot,
        'source', piece.source,
        'item_id', piece.item_id,
        'collection_code', code
      ));
    elsif piece.source = 'bundle' then
      reserved := public.charity_reserve_outfit_bundle(piece.item_id);
      holds := holds || jsonb_build_array(jsonb_build_object(
        'slot', piece.slot,
        'source', piece.source,
        'item_id', piece.item_id,
        'hold', reserved
      ));
    else
      raise exception 'Unknown outfit piece';
    end if;
  end loop;

  return jsonb_build_object('outfit_id', p_outfit, 'holds', holds);
end;
$$;

comment on function public.shopper_reserve_outfit(uuid) is
  'Reserve every piece in the caller''s outfit. Rail items use each shop''s reserve controls. The transaction rolls back if any piece cannot be reserved.';

-- ── shop bundle publish, reserve, sell ───────────────────────────────────────

create or replace function public.charity_publish_outfit_bundle(p_id uuid)
returns public.charity_outfit_bundles
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  bundle public.charity_outfit_bundles;
  parts numeric;
  piece_count integer;
begin
  if uid is null then
    raise exception 'Sign in to publish a bundle';
  end if;

  select * into bundle from public.charity_outfit_bundles where id = p_id;
  if bundle.id is null or not private.charity_can_access_shop(bundle.shop_id) then
    raise exception 'Bundle not found';
  end if;
  if bundle.status not in ('draft', 'unpublished') then
    raise exception 'Only a draft or unpublished bundle can be published';
  end if;

  select count(*), coalesce(sum(l.price_gbp), 0)
    into piece_count, parts
  from public.charity_outfit_bundle_items i
  join public.charity_workflow_listings l on l.id = i.listing_id
  where i.bundle_id = p_id
    and l.shop_id = bundle.shop_id
    and l.workflow_status = 'active'
    and l.held_by_bundle_id is null;

  if piece_count < 2 then
    raise exception 'A bundle needs at least two active listings from this shop';
  end if;
  if bundle.bundle_price_gbp > parts then
    raise exception 'Bundle price cannot be above the sum of parts';
  end if;

  update public.charity_outfit_bundles
  set status = 'published',
      sum_of_parts_gbp = parts,
      attention_reason = null,
      published_at = timezone('utc', now()),
      updated_at = timezone('utc', now())
  where id = p_id
  returning * into bundle;

  return bundle;
end;
$$;

create or replace function public.charity_reserve_outfit_bundle(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  bundle public.charity_outfit_bundles;
  code text;
  held integer;
begin
  if uid is null then
    raise exception 'Sign in to reserve';
  end if;

  select * into bundle
  from public.charity_outfit_bundles
  where id = p_id
  for update;

  if bundle.id is null or bundle.status <> 'published' then
    raise exception 'Bundle is not available';
  end if;

  if exists (
    select 1
    from public.charity_outfit_bundle_items i
    join public.charity_workflow_listings l on l.id = i.listing_id
    where i.bundle_id = p_id
      and (l.workflow_status <> 'active' or (l.held_by_bundle_id is not null and l.held_by_bundle_id <> p_id))
  ) then
    raise exception 'A component is no longer available';
  end if;

  code := lpad((floor(random() * 900000) + 100000)::int::text, 6, '0');

  update public.charity_outfit_bundles
  set status = 'reserved',
      collection_code = code,
      updated_at = timezone('utc', now())
  where id = p_id
  returning * into bundle;

  update public.charity_workflow_listings l
  set held_by_bundle_id = p_id,
      updated_at = timezone('utc', now())
  from public.charity_outfit_bundle_items i
  where i.bundle_id = p_id
    and l.id = i.listing_id
    and l.workflow_status = 'active';

  get diagnostics held = row_count;
  if held < 2 then
    raise exception 'A component is no longer available';
  end if;

  return jsonb_build_object(
    'id', bundle.id,
    'status', bundle.status,
    'collection_code', code,
    'bundle_price_gbp', bundle.bundle_price_gbp
  );
end;
$$;

create or replace function public.charity_sell_outfit_bundle(p_id uuid)
returns public.charity_outfit_bundles
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  bundle public.charity_outfit_bundles;
begin
  if uid is null then
    raise exception 'Sign in to mark a bundle sold';
  end if;

  select * into bundle from public.charity_outfit_bundles where id = p_id;
  if bundle.id is null or not private.charity_can_access_shop(bundle.shop_id) then
    raise exception 'Bundle not found';
  end if;
  if bundle.status not in ('published', 'reserved') then
    raise exception 'Only a published or reserved bundle can be sold';
  end if;

  update public.charity_workflow_listings l
  set workflow_status = 'sold',
      held_by_bundle_id = null,
      updated_at = timezone('utc', now())
  from public.charity_outfit_bundle_items i
  where i.bundle_id = p_id
    and l.id = i.listing_id
    and l.shop_id = bundle.shop_id;

  update public.charity_outfit_bundles
  set status = 'sold',
      attention_reason = null,
      updated_at = timezone('utc', now())
  where id = p_id
  returning * into bundle;

  return bundle;
end;
$$;

-- ── component sold separately ────────────────────────────────────────────────

create or replace function public.charity_unpublish_bundles_for_listing()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.workflow_status = 'sold' and old.workflow_status is distinct from 'sold' then
    update public.charity_outfit_bundles b
    set status = case when b.status in ('published', 'reserved') then 'unpublished' else b.status end,
        attention_reason = 'A component sold separately. The bundle was unpublished.',
        collection_code = '',
        updated_at = timezone('utc', now())
    where b.status in ('published', 'reserved', 'draft')
      and exists (
        select 1
        from public.charity_outfit_bundle_items i
        where i.bundle_id = b.id
          and i.listing_id = new.id
      );

    update public.charity_workflow_listings l
    set held_by_bundle_id = null,
        updated_at = timezone('utc', now())
    where l.held_by_bundle_id in (
      select i.bundle_id
      from public.charity_outfit_bundle_items i
      where i.listing_id = new.id
    )
      and l.id <> new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists charity_workflow_listings_bundle_component_sold on public.charity_workflow_listings;
create trigger charity_workflow_listings_bundle_component_sold
  after update of workflow_status on public.charity_workflow_listings
  for each row
  execute function public.charity_unpublish_bundles_for_listing();

revoke all on function public.charity_browse_outfit_bundles() from public;
revoke all on function public.shopper_outfit_by_share(text) from public;
revoke all on function public.shopper_reserve_outfit(uuid) from public;
revoke all on function public.charity_publish_outfit_bundle(uuid) from public;
revoke all on function public.charity_reserve_outfit_bundle(uuid) from public;
revoke all on function public.charity_sell_outfit_bundle(uuid) from public;
revoke all on function public.charity_unpublish_bundles_for_listing() from public;

grant execute on function public.charity_browse_outfit_bundles() to anon, authenticated;
grant execute on function public.shopper_outfit_by_share(text) to anon, authenticated;
grant execute on function public.shopper_reserve_outfit(uuid) to authenticated;
grant execute on function public.charity_publish_outfit_bundle(uuid) to authenticated;
grant execute on function public.charity_reserve_outfit_bundle(uuid) to authenticated;
grant execute on function public.charity_sell_outfit_bundle(uuid) to authenticated;
