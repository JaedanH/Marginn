import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const sql = readFileSync(
  new URL("../supabase/migrations/20261219153632_scan_failure_streak_hardening.sql", import.meta.url),
  "utf8",
);

describe("scan failure streak hardening migration", () => {
  it("revokes the text overload by regprocedure signature", () => {
    assert.match(sql, /to_regprocedure\('public\.scan_failure_streak_record\(uuid, text\)'\)/);
    assert.match(
      sql,
      /revoke all on function public\.scan_failure_streak_record\(uuid, text\) from public, anon, authenticated/,
    );
    assert.doesNotMatch(sql, /pg_get_function_identity_arguments\(p\.oid\) = 'uuid, text'/);
  });

  it("adds window_start and updated_at idempotently and keeps service_role grants", () => {
    assert.match(sql, /add column if not exists window_start timestamptz/);
    assert.match(sql, /add column if not exists updated_at timestamptz/);
    assert.match(sql, /create table if not exists public\.scan_failure_streaks/);
    assert.match(
      sql,
      /revoke all on function public\.scan_failure_streak_record\(uuid, integer\) from public, anon, authenticated/,
    );
    assert.match(
      sql,
      /grant execute on function public\.scan_failure_streak_record\(uuid, integer\) to service_role/,
    );
    assert.match(sql, /grant select, insert, update, delete on table public\.scan_failure_streaks to service_role/);
    assert.doesNotMatch(sql, /grant execute on function public\.scan_failure_streak_record\(uuid, integer\) to anon/);
    assert.doesNotMatch(sql, /grant execute on function public\.scan_failure_streak_record\(uuid, text\) to authenticated/);
  });
});
