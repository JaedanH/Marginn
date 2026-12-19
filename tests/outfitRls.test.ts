import { describe, test } from 'node:test';
import { equal, ok } from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('outfit builder RLS', () => {
  test('migration enables owner, shop, and published-only access', () => {
    const sql = readFileSync(resolve('supabase/migrations/20261219150000_outfit_builder.sql'), 'utf8');
    ok(sql.includes('enable row level security'));
    ok(sql.includes('owner_user_id'));
    ok(sql.includes('private.charity_can_access_shop'));
    ok(sql.includes("where b.status = 'published'"));
    ok(sql.includes('set search_path = public, pg_temp'));
    ok(sql.includes('if uid is null then'));
    ok(sql.includes('NOT applied to the live project'));
  });

  test('local postgres enforces shopper and shop policies', () => {
    const ready = spawnSync('pg_isready', ['-h', '/var/run/postgresql'], { encoding: 'utf8' });
    if (ready.status !== 0) {
      throw new Error(`Local Postgres is required for RLS tests: ${ready.stderr || ready.stdout}`);
    }
    const run = spawnSync(
      'sudo',
      ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-f', 'tests/outfitRls.sql'],
      { encoding: 'utf8', cwd: resolve('.') },
    );
    equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
    ok(run.stdout.includes('outfit rls ok'));
  });
});
