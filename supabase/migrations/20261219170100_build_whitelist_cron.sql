-- Weekly pg_cron → build-whitelist Edge Function.
-- Idempotent. Does not run against the live project by itself.
-- Requires pg_cron + pg_net (Dashboard → Database → Extensions) and Vault.
--
-- Vault secret names (create these yourself; values are never stored in git):
--   project_url              e.g. https://<project-ref>.supabase.co
--   build_whitelist_secret   same value as Edge secret BUILD_WHITELIST_SECRET
--
-- Example (run in the SQL editor, not in this migration):
--   select vault.create_secret('https://YOUR_PROJECT_REF.supabase.co', 'project_url');
--   select vault.create_secret('YOUR_LONG_RANDOM_SECRET', 'build_whitelist_secret');
--
-- Schedule: Sunday 03:00 UTC (03:00 Europe/London in winter; 04:00 London in summer).
-- The function chains remaining brand batches itself.

create extension if not exists pg_cron with schema extensions;
create extension if not exists pg_net with schema extensions;

do $$
declare
  project_url text;
  whitelist_secret text;
  job_command text;
begin
  if to_regclass('cron.job') is null then
    raise notice 'build_whitelist_cron: cron.job missing — enable pg_cron, then re-apply';
    return;
  end if;

  begin
    select decrypted_secret into project_url
    from vault.decrypted_secrets
    where name = 'project_url'
    limit 1;
  exception
    when undefined_table then
      raise notice 'build_whitelist_cron: vault.decrypted_secrets missing — skip schedule';
      return;
    when insufficient_privilege then
      raise notice 'build_whitelist_cron: cannot read vault.decrypted_secrets — skip schedule';
      return;
  end;

  begin
    select decrypted_secret into whitelist_secret
    from vault.decrypted_secrets
    where name = 'build_whitelist_secret'
    limit 1;
  exception
    when undefined_table then
      raise notice 'build_whitelist_cron: vault.decrypted_secrets missing — skip schedule';
      return;
    when insufficient_privilege then
      raise notice 'build_whitelist_cron: cannot read vault.decrypted_secrets — skip schedule';
      return;
  end;

  if project_url is null or length(trim(project_url)) = 0 then
    raise notice 'build_whitelist_cron: Vault secret project_url is missing — skip schedule';
    return;
  end if;

  if whitelist_secret is null or length(trim(whitelist_secret)) = 0 then
    raise notice 'build_whitelist_cron: Vault secret build_whitelist_secret is missing — skip schedule';
    return;
  end if;

  -- Read secrets at run time so rotating Vault values does not require a new migration.
  job_command := $cron$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url' limit 1)
        || '/functions/v1/build-whitelist',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'X-Build-Whitelist-Secret', (
          select decrypted_secret from vault.decrypted_secrets
          where name = 'build_whitelist_secret'
          limit 1
        )
      ),
      body := '{"brand_offset":0,"brand_limit":4,"chain":true}'::jsonb,
      timeout_milliseconds := 150000
    ) as request_id;
  $cron$;

  -- Same job name replaces the previous command (pg_cron upsert).
  perform cron.schedule(
    'build-whitelist-weekly',
    '0 3 * * 0',
    job_command
  );

  raise notice 'build_whitelist_cron: scheduled build-whitelist-weekly for Sunday 03:00 UTC';
end $$;
