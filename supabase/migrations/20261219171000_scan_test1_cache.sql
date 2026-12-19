-- Optional perceptual-hash and SHA-256 cache for Test Scanner 1 (test-scanner-1).
-- Service role only. The classic analyse-item tables are unchanged.
-- The function scans even when this table is absent; cache reads and writes are skipped.
-- Do not apply this from an agent session. Timestamp 20261219171000 avoids
-- colliding with 20261219170000_item_whitelist_aggregates.sql on PR #19.

create table if not exists public.scan_test1_cache (
  cache_key text primary key,
  phash text,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists scan_test1_cache_phash_idx
  on public.scan_test1_cache (phash)
  where phash is not null;

create index if not exists scan_test1_cache_created_at_idx
  on public.scan_test1_cache (created_at desc);

comment on table public.scan_test1_cache is
  'Optional Test Scanner 1 result cache keyed by sha:<hex> or ph:<64-bit perceptual hash>. Written by test-scanner-1 with the service role.';

alter table public.scan_test1_cache enable row level security;

drop policy if exists scan_test1_cache_service_all on public.scan_test1_cache;
create policy scan_test1_cache_service_all
  on public.scan_test1_cache
  for all
  to service_role
  using (true)
  with check (true);

revoke all on table public.scan_test1_cache from public, anon, authenticated;
grant all on table public.scan_test1_cache to service_role;
