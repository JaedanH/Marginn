-- item_fingerprints: global scan-result cache used by analyse-item.
--
-- Copied from the live Marginn database (project nuvizoiozourydaqwvqp) on 18 Dec 2026.
-- The table was already in production and was not in git. Column names, types,
-- defaults, indexes, RLS, and policies below match that database.
-- embedding_hash is the SHA-256 hex of the scan image (see fingerprintFromMultipleScanBase64),
-- not a vector. analyse-item looks up by embedding_hash or fingerprint_id and
-- writes cached_result schema version 3.
--
-- Live scans.fingerprint (nullable text, no index) is also missing from git.
-- analyse-item writes it on every persisted scan. ADD COLUMN IF NOT EXISTS is a no-op on live.
--
-- Safe to run on live: CREATE is IF NOT EXISTS, and policies are created only when missing.
-- Authenticated SELECT is USING (true), matching live: any signed-in user can read every
-- cached row. There is no user_id. anon is granted table privileges but has no policy,
-- so RLS denies anon. Confirm this is still what you want before applying on a new project.

create table if not exists public.item_fingerprints (
  fingerprint_id text not null,
  brand text not null,
  item_type text,
  colour text,
  condition text,
  embedding_hash text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  average_price numeric,
  scan_count integer not null default 1,
  last_seen timestamptz not null default now(),
  cached_result jsonb,
  cached_result_schema_version integer not null default 1,
  product_name text,
  optimised_query text,
  google_vision_confidence numeric,
  constraint item_fingerprints_pkey primary key (fingerprint_id)
);

comment on table public.item_fingerprints is
  'Deterministic item identity keyed by fingerprint_id (brand prefix + item hash). Primary lookup for item metadata.';

create index if not exists item_fingerprints_brand_name_idx
  on public.item_fingerprints (brand);

create index if not exists item_fingerprints_embedding_hash_idx
  on public.item_fingerprints (embedding_hash)
  where embedding_hash is not null;

create unique index if not exists item_fingerprints_embedding_hash_unique_idx
  on public.item_fingerprints (embedding_hash)
  where embedding_hash is not null;

alter table public.item_fingerprints enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'item_fingerprints'
      and policyname = 'item_fingerprints_select_authenticated'
  ) then
    create policy item_fingerprints_select_authenticated
      on public.item_fingerprints
      for select
      to authenticated
      using (true);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'item_fingerprints'
      and policyname = 'item_fingerprints_service_all'
  ) then
    create policy item_fingerprints_service_all
      on public.item_fingerprints
      for all
      to service_role
      using (true)
      with check (true);
  end if;
end $$;

grant select, insert, update, delete, truncate, references, trigger
  on public.item_fingerprints to anon, authenticated, service_role;

alter table public.scans
  add column if not exists fingerprint text;

comment on column public.scans.fingerprint is
  'Item fingerprint id (XXX-XXXXXX) written by analyse-item. Verified present on live scans on 18 Dec 2026; absent from earlier git migrations.';
