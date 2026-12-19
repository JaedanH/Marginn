import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { resolveBrandAndStyle } from '../src/charity/brandStyle.ts';
import { REFERRAL_ORDER_COLUMN, formatReferralDate, referralWhen } from '../src/lib/referralOrder.ts';
import { scansRemaining } from '../src/lib/scansRemaining.ts';
import { scannedDraftTitle } from '../src/listings/draftTitle.ts';
import { giftAidForRole, hmrcGiftAidCsv, type GiftAidDonor, type GiftAidSale } from '../src/listings/giftAid.ts';
import { createDraft, sampleWorkflow } from '../src/listings/workflow.ts';

const MIGRATION = 'supabase/migrations/20261219154334_smoke_test_account_referrals_storage.sql';

describe('smoke-test fixes', () => {
  it('orders referrals by date_referred, which exists on the live table', () => {
    assert.equal(REFERRAL_ORDER_COLUMN, 'date_referred');
    assert.equal(referralWhen({ date_referred: '2026-12-01T00:00:00.000Z' }), '2026-12-01T00:00:00.000Z');
    assert.equal(formatReferralDate({ created_at: null, date_referred: null }), '—');
  });

  it('uses one remaining-scan figure and does not treat a missing profile as zero', () => {
    assert.equal(scansRemaining(null), 5);
    assert.equal(scansRemaining({ plan: 'free', scans_limit: 5 }), 5);
    assert.equal(scansRemaining({ plan: 'free', scans_limit: 0 }), 0);
  });

  it('titles a QC draft from the scan, not the photo filename', () => {
    assert.equal(scannedDraftTitle({ title: 'sample nike hoodie.jpg', brand: 'Nike', category: 'hoodie' }), 'Nike Hoodie');
    assert.equal(scannedDraftTitle({ brand: "Levi's", category: 'jeans' }), "Levi's Jeans");
    assert.equal(scannedDraftTitle({ title: 'Wax jacket' }), 'Wax jacket');
  });

  it('keeps a typed brand in the brand field when it was stored as style', () => {
    assert.deepEqual(resolveBrandAndStyle('', "Levi's"), { brand: "Levi's", style: '' });
    assert.deepEqual(resolveBrandAndStyle('Barbour', 'Bedale'), { brand: 'Barbour', style: 'Bedale' });
  });

  it('stores draft photos and scan specifics on the QC listing', () => {
    const state = sampleWorkflow({ organisationId: 'practice-org', shopId: 'practice-shop', nowMs: Date.now() });
    const created = createDraft(state, {
      id: 'draft-photo',
      organisationId: 'practice-org',
      shopId: 'practice-shop',
      title: 'Nike Hoodie',
      priceGbp: 8,
      brand: 'Nike',
      createdByName: 'Volunteer',
      now: '2026-12-19T12:00:00.000Z',
      photoUrls: ['data:image/jpeg;base64,abc'],
      category: 'Hoodie',
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.deepEqual(created.listing.photoUrls, ['data:image/jpeg;base64,abc']);
    assert.equal(created.listing.specifics.category, 'Hoodie');
  });

  it('builds a Gift Aid CSV row from a joined donor and sale, and hides other shops', () => {
    const donors: GiftAidDonor[] = [
      { id: 'd1', title: 'Ms', firstName: 'Anita', lastName: 'Patel', house: '14', postcode: 'BS1 4ST', shopId: 'shop-a', shopName: 'A', region: '' },
      { id: 'd2', title: 'Mr', firstName: 'Chidi', lastName: 'Okonkwo', house: '8', postcode: 'LS1 4DY', shopId: 'shop-b', shopName: 'B', region: '' },
    ];
    const sales: GiftAidSale[] = [
      { id: 's1', donorId: 'd1', listingTitle: 'Jeans', shopId: 'shop-a', shopName: 'A', region: '', soldAt: '2026-12-01', netProceedsGbp: 12, notified: false },
      { id: 's2', donorId: 'd2', listingTitle: 'Coat', shopId: 'shop-b', shopName: 'B', region: '', soldAt: '2026-12-02', netProceedsGbp: 18, notified: false },
    ];
    const shopView = giftAidForRole('shop_manager', 'shop-a', donors, sales);
    assert.deepEqual(shopView.donors.map((row) => row.id), ['d1']);
    const csv = hmrcGiftAidCsv(shopView.donors, shopView.sales);
    assert.match(csv.csv, /Anita,Patel/);
    assert.doesNotMatch(csv.csv, /Okonkwo/);
    const hq = giftAidForRole('hq_admin', 'shop-a', donors, sales);
    assert.equal(hq.donors.length, 2);
  });

  it('ships an idempotent migration for profiles, brands, referrals, and listing photos', () => {
    const sql = readFileSync(new URL(`../${MIGRATION}`, import.meta.url), 'utf8');
    assert.match(sql, /profiles_select_own/);
    assert.match(sql, /brands_select_authenticated/);
    assert.match(sql, /ADD COLUMN IF NOT EXISTS created_at/);
    assert.match(sql, /listing-photos/);
    assert.match(sql, /Not applied to the live project/);
  });

  it('keeps the pages that overflowed at 390px from using a fixed wide layout', () => {
    const scan = readFileSync(new URL('../src/pages/scan/page.tsx', import.meta.url), 'utf8');
    const refer = readFileSync(new URL('../src/pages/dashboard/refer/page.tsx', import.meta.url), 'utf8');
    const history = readFileSync(new URL('../src/pages/dashboard/history/page.tsx', import.meta.url), 'utf8');
    const settings = readFileSync(new URL('../src/pages/dashboard/settings/page.tsx', import.meta.url), 'utf8');
    const layout = readFileSync(new URL('../src/pages/dashboard/components/DashboardLayout.tsx', import.meta.url), 'utf8');
    assert.match(scan, /overflow-x-auto/);
    assert.match(scan, /flex-col gap-6 lg:flex-row/);
    assert.match(refer, /grid-cols-1 gap-3 sm:grid-cols-3/);
    assert.match(history, /overflow-x-auto/);
    assert.match(settings, /overflow-x-hidden/);
    assert.match(layout, /overflow-x-hidden/);
  });
});
