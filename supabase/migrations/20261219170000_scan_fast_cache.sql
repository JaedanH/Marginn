-- Perceptual-hash and SHA-256 cache for analyse-item-fast.
-- Service role only. The classic analyse-item tables are unchanged.
-- Do not apply this from an agent session; apply it on Supabase when deploying.

create table if not exists public.scan_fast_cache (
  cache_key text primary key,
  phash text,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists scan_fast_cache_phash_idx
  on public.scan_fast_cache (phash)
  where phash is not null;

create index if not exists scan_fast_cache_created_at_idx
  on public.scan_fast_cache (created_at desc);

comment on table public.scan_fast_cache is
  'Fast scanner result cache keyed by sha:<hex> or ph:<64-bit perceptual hash>. Written by analyse-item-fast with the service role.';

alter table public.scan_fast_cache enable row level security;

drop policy if exists scan_fast_cache_service_all on public.scan_fast_cache;
create policy scan_fast_cache_service_all
  on public.scan_fast_cache
  for all
  to service_role
  using (true)
  with check (true);

revoke all on table public.scan_fast_cache from public, anon, authenticated;
grant all on table public.scan_fast_cache to service_role;
