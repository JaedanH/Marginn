-- Shop postage labels and the auto-list preference.
-- Not applied by this change. Run it yourself on Supabase after the marketplace migration.
-- The floor stores the auto-list toggle and label snapshot in this browser, so the
-- screens work before these columns exist. Public browse does not select postage_label.

do $$
begin
  if to_regclass('public.charity_shops') is not null
     and not exists (
       select 1
       from information_schema.columns
       where table_schema = 'public'
         and table_name = 'charity_shops'
         and column_name = 'auto_list_high_value'
     ) then
    alter table public.charity_shops
      add column auto_list_high_value boolean not null default false;
    comment on column public.charity_shops.auto_list_high_value is
      'When true, a high-value scan fills a listing draft for one tap to publish. The browser copy of this preference works before the column exists.';
  end if;

  if to_regclass('public.charity_marketplace_listings') is null then
    raise notice 'charity_marketplace_listings is absent; postage columns skipped';
    return;
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'charity_marketplace_listings'
      and column_name = 'label_status'
  ) then
    alter table public.charity_marketplace_listings
      add column label_status text not null default 'none';
    comment on column public.charity_marketplace_listings.label_status is
      'none, ready_to_dispatch after a label is created, or dispatched once the shop marks it posted.';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'charity_marketplace_listings'
      and column_name = 'postage_label'
  ) then
    alter table public.charity_marketplace_listings
      add column postage_label jsonb;
    comment on column public.charity_marketplace_listings.postage_label is
      'Sandbox or carrier label snapshot for the shop desk. Not selected by charity_browse_marketplace.';
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'charity_marketplace_listings_label_status_check'
      and conrelid = 'public.charity_marketplace_listings'::regclass
  ) then
    alter table public.charity_marketplace_listings
      add constraint charity_marketplace_listings_label_status_check
      check (label_status in ('none', 'ready_to_dispatch', 'dispatched'));
  end if;
end $$;
