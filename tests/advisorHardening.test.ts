import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const sql = readFileSync(new URL('../supabase/migrations/20261218150000_advisor_security_hardening.sql', import.meta.url), 'utf8');

describe('advisor hardening migration', () => {
  it('locks reservation settlement to postgres and the service role', () => {
    assert.match(sql, /revoke all on function public\.charity_settle_reservations\(\) from public, anon, authenticated/);
    assert.match(sql, /grant execute on function public\.charity_settle_reservations\(\) to postgres, service_role/);
    assert.doesNotMatch(sql, /grant execute on function public\.charity_settle_reservations\(\) to authenticated/);
  });

  it('keeps the six public RPCs executable by anon', () => {
    for (const name of [
      'charity_browse_items',
      'charity_browse_marketplace',
      'charity_public_impact',
      'charity_area_insights',
      'get_scan_by_share_token',
      'profile_id_for_referral_code',
    ]) {
      assert.match(sql, new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to anon, authenticated`));
    }
    assert.match(sql, /revoke execute on function public\.charity_reserve_item\(uuid\) from anon/);
    assert.match(sql, /revoke execute on function public\.charity_create_organisation\(text, text, text\) from anon/);
  });

  it('records scan failures only for the service role and pins search_path', () => {
    assert.match(sql, /scan failures are recorded by the scan service/);
    assert.match(sql, /revoke all on function public\.scan_failure_streak_record\(uuid, integer\) from public, anon, authenticated/);
    assert.match(sql, /set search_path = public/);
    assert.match(sql, /private', 'charity_reject_mutation'/);
  });

  it('revokes truncate and deletes the listing app does not use', () => {
    assert.match(sql, /revoke truncate on table/);
    assert.match(sql, /charity_audit_log/);
    const deleteRevoke = sql.slice(sql.indexOf('revoke delete on table'), sql.indexOf('from anon, authenticated', sql.indexOf('revoke delete on table')));
    assert.match(deleteRevoke, /charity_workflow_listings/);
    assert.match(deleteRevoke, /charity_audit_log/);
    assert.doesNotMatch(deleteRevoke, /charity_selling_strategies/);
    assert.doesNotMatch(deleteRevoke, /charity_listing_exports/);
    assert.doesNotMatch(deleteRevoke, /charity_regions/);
  });

  it('stops trustees writing strategies and exporting, and keeps the preset seed', () => {
    assert.match(sql, /charity_selling_strategies_no_trustee_insert/);
    assert.match(sql, /charity_listing_exports_no_trustee_delete/);
    assert.match(sql, /Buy It Now GTC/);
    assert.match(sql, /a strategy cannot be marked built-in after it is saved/);
    assert.doesNotMatch(sql, /builtin = false and \(select private\.charity_is_org_member/);
  });

  it('limits Gift Aid donor reads and stamps the audit actor on the server', () => {
    assert.match(sql, /charity_can_read_gift_aid_donor/);
    assert.match(sql, /m\.role in \('shop_manager', 'volunteer'\)/);
    assert.match(sql, /charity_is_chain_admin/);
    assert.match(sql, /add column if not exists actor_user_id uuid/);
    assert.match(sql, /new\.actor_user_id := uid/);
    assert.match(sql, /new\.actor_name := coalesce\(stamped, 'Signed-in member'\)/);
    assert.match(sql, /grant insert \(\s*organisation_id,\s*shop_id,\s*action,\s*subject,\s*detail\s*\)/);
    assert.doesNotMatch(sql, /grant insert \([^)]*actor_name/);
  });

  it('indexes the five new foreign keys and splits the all-action write policies', () => {
    assert.match(sql, /charity_workflow_listings_approved_by_idx/);
    assert.match(sql, /charity_gift_aid_donors_shop_idx/);
    assert.match(sql, /charity_gift_aid_sales_organisation_idx/);
    assert.match(sql, /charity_gift_aid_sales_listing_idx/);
    assert.match(sql, /charity_memberships_region_idx/);
    assert.match(sql, /drop policy if exists charity_regions_write/);
    assert.match(sql, /drop policy if exists charity_channel_connections_write/);
    assert.match(sql, /drop policy if exists charity_gift_aid_sales_write/);
    assert.match(sql, /drop policy if exists charity_gift_aid_donors_write/);
    assert.doesNotMatch(sql, /scans_user_id_idx/);
    assert.doesNotMatch(sql, /profiles_referral_code_unique/);
  });
});
