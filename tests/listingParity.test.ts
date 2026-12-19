import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { assistedDelistReminder } from '../src/listings/assisted.ts';
import { code128Modules, code128Svg, code128Values } from '../src/listings/code128.ts';
import { appendDelists, matchChannelSales, planDelists } from '../src/listings/delist.ts';
import { auditInsertPayload } from '../src/listings/auditPayload.ts';
import { giftAidClaimValue, giftAidForRole, hmrcGiftAidCsv, type GiftAidDonor, type GiftAidSale } from '../src/listings/giftAid.ts';
import { buildHqReport } from '../src/listings/hq.ts';
import { labelModel, listingSku, qrSvg } from '../src/listings/labels.ts';
import { LISTING_PARITY_MIGRATION, listingShellNotice, parityNotice } from '../src/listings/parityStore.ts';
import { checkProhibited, publishBlocked } from '../src/listings/prohibited.ts';
import { nextDrop, previewDrops, resolveFloor, runDueReprices } from '../src/listings/reprice.ts';
import { can, canReadGiftAidDonor, visibleShops } from '../src/listings/rbac.ts';
import { needsAttention, sampleWorkflow, type DelistRecord, type WorkflowListing } from '../src/listings/workflow.ts';
import { runBulkQueue } from '../src/listings/bulk.ts';

const NOW = Date.parse('2026-12-17T12:00:00.000Z');

function shop() {
  return sampleWorkflow({ organisationId: 'practice-org', shopId: 'practice-shop', nowMs: NOW });
}

describe('auto-delist', () => {
  it('plans a delist for every exported channel except the one that sold', () => {
    const listing = shop().listings.find((row) => row.id === 'sample-levis')!;
    const plan = planDelists(listing, 'ebay');
    assert.deepEqual(plan.map((row) => row.marketplace).sort(), ['shopify', 'vinted']);
    assert.equal(plan.find((row) => row.marketplace === 'shopify')?.access, 'official');
    assert.equal(plan.find((row) => row.marketplace === 'vinted')?.access, 'partner');
  });

  it('keeps a failed delist and a manual reminder in the attention queue', () => {
    const state = shop();
    const listing = state.listings.find((row) => row.id === 'sample-levis')!;
    const at = '2026-12-17T12:30:00.000Z';
    const records: DelistRecord[] = [
      {
        id: 'd1',
        marketplace: 'shopify',
        externalId: 'shopify-9001',
        status: 'failed',
        detail: 'Sign in to delist on the Shopify official API. Nothing was removed and nothing was scraped.',
        at,
      },
      {
        id: 'd2',
        marketplace: 'vinted',
        externalId: 'manual',
        status: 'manual_reminder',
        detail: assistedDelistReminder(listing, 'vinted'),
        at,
      },
    ];
    const next = appendDelists(listing, records);
    const attention = needsAttention(state.listings.map((row) => (row.id === listing.id ? next : row)));
    assert.ok(attention.failures.some((row) => row.kind === 'delist' && row.marketplace === 'shopify' && row.status === 'failed'));
    assert.ok(attention.failures.some((row) => row.kind === 'delist' && row.status === 'manual_reminder'));
    assert.match(records[1]?.detail ?? '', /Take it down on Vinted/);
  });

  it('matches a channel sale by SKU and ignores unknown SKUs', () => {
    const listings = shop().listings;
    const matches = matchChannelSales(listings, [
      { sku: 'SH-B1-003', marketplace: 'ebay', orderId: 'order-1' },
      { sku: 'missing', marketplace: 'shopify', orderId: 'order-2' },
    ]);
    assert.deepEqual(matches, [{ listingId: 'sample-levis', marketplace: 'ebay', orderId: 'order-1' }]);
  });
});

describe('repricing floor and schedule', () => {
  it('never drops below the floor, and a blank floor uses cost', () => {
    assert.deepEqual(nextDrop(20, 10, 12), { next: 18, held: false });
    assert.deepEqual(nextDrop(13, 10, 12), { next: 12, held: false });
    assert.deepEqual(nextDrop(12, 10, 12), { next: 12, held: true });
    const donated = { floorPriceGbp: null, tracking: { costGbp: 4 } } as WorkflowListing;
    assert.equal(resolveFloor(donated), 4);
    const explicit = { floorPriceGbp: 9, tracking: { costGbp: 4 } } as WorkflowListing;
    assert.equal(resolveFloor(explicit), 9);
  });

  it('runs a due drop and a due relist, and leaves a future plan untouched', () => {
    const state = shop();
    const strategy = state.strategies.find((row) => row.kind === 'reprice_relist')!;
    const base = state.listings.find((row) => row.id === 'sample-levis')!;
    const wool: WorkflowListing = {
      ...base,
      id: 'sample-wool',
      title: 'Wool overcoat',
      priceGbp: 20,
      floorPriceGbp: 12,
      strategyId: strategy.id,
      approvedAt: new Date(NOW - 31 * 86400000).toISOString(),
      createdAt: new Date(NOW - 40 * 86400000).toISOString(),
      lastRepriceAt: null,
      lastRelistAt: null,
      exports: [],
      priceEvents: [],
    };
    const preview = previewDrops(wool, strategy, NOW, 6);
    assert.equal(preview[0]?.dueNow, true);
    assert.equal(preview[0]?.priceGbp, 18);
    assert.ok(preview.some((row) => row.held && row.priceGbp === 12));
    const run = runDueReprices([wool], state.strategies, '2026-12-17T12:00:00.000Z');
    const updated = run.listings.find((row) => row.id === 'sample-wool')!;
    assert.equal(updated.priceGbp, 18);
    assert.ok(run.events.some((row) => row.listingId === 'sample-wool' && row.kind === 'price_drop'));
    assert.ok(run.events.some((row) => row.listingId === 'sample-wool' && row.kind === 'relist'));
    const again = runDueReprices(run.listings, state.strategies, '2026-12-17T12:00:00.000Z');
    assert.equal(again.listings.find((row) => row.id === 'sample-wool')?.priceGbp, 18);
    assert.equal(again.events.length, 0);
  });
});

describe('prohibited items', () => {
  it('blocks weapons, counterfeits, and recalled goods', () => {
    const knife = checkProhibited({ title: 'Kitchen knife', description: '', category: 'Home', brand: '' });
    assert.equal(knife.blocks[0]?.code, 'weapon');
    assert.equal(publishBlocked(knife, [])?.severity, 'block');
    const fake = checkProhibited({ title: 'Replica trainer', description: '1:1 mirror quality', category: '', brand: 'Nike' });
    assert.ok(fake.blocks.some((row) => row.code === 'counterfeit'));
    const recall = checkProhibited({ title: 'Pushchair', description: 'This model was recalled', category: '', brand: '' });
    assert.equal(recall.blocks[0]?.code, 'recalled');
  });

  it('warns on untested electricals and lets a PAT pass dismiss the warning', () => {
    const kettle = checkProhibited({ title: 'Kettle', description: 'Used', category: 'Electrical', brand: '' });
    assert.equal(kettle.warnings[0]?.code, 'electrical');
    assert.equal(publishBlocked(kettle, [])?.code, 'electrical');
    assert.equal(publishBlocked(kettle, ['electrical']), null);
    const passed = checkProhibited({ title: 'Kettle', description: 'PAT tested pass', category: '', brand: '' });
    assert.equal(passed.findings.length, 0);
  });
});

describe('barcode and SKU labels', () => {
  it('encodes Code 128 set B with the public start, checksum, and stop', () => {
    assert.deepEqual(code128Values('HI'), [104, 40, 41, 20, 106]);
    assert.equal(code128Modules('HI'), '2112142311132313112212312331112');
    const svg = code128Svg('SH-B1-003');
    assert.match(svg, /^<svg/);
    assert.match(svg, /rect/);
    assert.throws(() => code128Values(''), /at least one/);
  });

  it('builds a scannable QR and a label for a listing without a SKU', () => {
    const svg = qrSvg('SH-D-011');
    assert.match(svg, /<rect /);
    const listing = shop().listings.find((row) => row.id === 'sample-ralph')!;
    const blank = { ...listing, tracking: { ...listing.tracking, sku: '' } };
    assert.match(listingSku(blank), /^MG-/);
    const model = labelModel(listing);
    assert.equal(model.sku, 'SH-C-022');
    assert.equal(model.giftAid, true);
    assert.match(model.barcodeSvg, /Code 128/);
    assert.match(model.qrSvg, /<svg/);
  });
});

describe('Gift Aid HMRC CSV', () => {
  const donor: GiftAidDonor = {
    id: 'donor-1',
    title: 'Ms',
    firstName: 'Anita',
    lastName: 'Patel-Jones',
    house: '14',
    postcode: 'bs14st',
    shopId: 'shop',
    shopName: 'Bristol',
    region: 'South West',
  };
  const sale: GiftAidSale = {
    id: 'sale-1',
    donorId: 'donor-1',
    listingTitle: 'Coat',
    shopId: 'shop',
    shopName: 'Bristol',
    region: 'South West',
    soldAt: '2026-12-01T00:00:00.000Z',
    netProceedsGbp: 12,
    notified: false,
  };

  it('uses the Charities Online columns and 25 percent of net proceeds', () => {
    assert.equal(giftAidClaimValue(12), 3);
    const claim = hmrcGiftAidCsv([donor], [sale]);
    const [header, row] = claim.csv.trim().split('\n');
    assert.equal(header, 'Item,Title,First name,Last name,House name or number,Postcode,Aggregated donations,Sponsored event,Donation date,Amount');
    assert.equal(row, '1,Ms,Anita,Patel Jones,14,BS1 4ST,,,01/12/26,12.00');
    assert.equal(claim.claimGbp, 3);
    assert.equal(claim.rejected.length, 0);
  });

  it('rejects a donor who cannot go on the schedule', () => {
    const claim = hmrcGiftAidCsv([{ ...donor, title: 'Madam' }], [sale]);
    assert.equal(claim.csv.trim().split('\n').length, 1);
    assert.match(claim.rejected[0] ?? '', /title/);
  });

  it('lets HQ and the donor shop read names, and keeps other shops and trustees out', () => {
    const leeds: GiftAidDonor = { ...donor, id: 'donor-leeds', shopId: 'leeds', lastName: 'Okonkwo', firstName: 'Chidi' };
    const leedsSale: GiftAidSale = { ...sale, id: 'sale-leeds', donorId: 'donor-leeds', shopId: 'leeds', listingTitle: 'Coat' };
    assert.equal(canReadGiftAidDonor('hq_admin', 'shop', 'leeds'), true);
    assert.equal(canReadGiftAidDonor('chain_admin', 'shop', 'leeds'), true);
    assert.equal(canReadGiftAidDonor('volunteer', 'shop', 'shop'), true);
    assert.equal(canReadGiftAidDonor('shop_manager', 'shop', 'shop'), true);
    assert.equal(canReadGiftAidDonor('volunteer', 'shop', 'leeds'), false);
    assert.equal(canReadGiftAidDonor('trustee_readonly', 'shop', 'shop'), false);
    assert.equal(canReadGiftAidDonor('regional_manager', 'shop', 'shop'), false);

    const hq = giftAidForRole('hq_admin', 'shop', [donor, leeds], [sale, leedsSale]);
    const hqClaim = hmrcGiftAidCsv(hq.donors, hq.sales);
    assert.match(hqClaim.csv, /Patel Jones/);
    assert.match(hqClaim.csv, /Okonkwo/);
    assert.equal(hqClaim.rejected.length, 0);

    const volunteer = giftAidForRole('volunteer', 'shop', [donor, leeds], [sale, leedsSale]);
    const volunteerClaim = hmrcGiftAidCsv(volunteer.donors, volunteer.sales);
    assert.match(volunteerClaim.csv, /Patel Jones/);
    assert.doesNotMatch(volunteerClaim.csv, /Okonkwo/);
    assert.equal(volunteer.donors.length, 1);

    const trustee = giftAidForRole('trustee_readonly', 'shop', [donor, leeds], [sale, leedsSale]);
    assert.equal(trustee.donors.length, 0);
    assert.equal(hmrcGiftAidCsv(trustee.donors, trustee.sales).csv.trim().split('\n').length, 1);
  });
});

describe('audit insert payload', () => {
  it('does not send actor name or actor user id for the client to choose', () => {
    const row = auditInsertPayload({
      organisationId: '11111111-1111-4111-8111-111111111111',
      shopId: '22222222-2222-4222-8222-222222222222',
      action: 'approve',
      subject: 'Coat',
      detail: 'Approved and marked active.',
    });
    assert.deepEqual(Object.keys(row).sort(), ['action', 'detail', 'organisation_id', 'shop_id', 'subject']);
    assert.equal('actor_name' in row, false);
    assert.equal('actor_user_id' in row, false);
  });
});

describe('listing notices', () => {
  it('names the parity migration only when those tables are missing', () => {
    assert.match(parityNotice('missing'), new RegExp(LISTING_PARITY_MIGRATION));
    assert.doesNotMatch(parityNotice('practice'), new RegExp(LISTING_PARITY_MIGRATION));
    assert.doesNotMatch(parityNotice('practice'), /Apply migration/);
    const practice = listingShellNotice({ source: 'local', notice: 'Practice listings on this browser.', tablesMissing: false });
    assert.doesNotMatch(practice ?? '', new RegExp(LISTING_PARITY_MIGRATION));
    const missing = listingShellNotice({ source: 'local', notice: 'Tables missing.', tablesMissing: true });
    assert.match(missing ?? '', new RegExp(LISTING_PARITY_MIGRATION));
  });
});

describe('RBAC guards', () => {
  it('keeps trustees read only and scopes shop staff', () => {
    assert.equal(can('trustee_readonly', 'approve'), false);
    assert.equal(can('trustee_readonly', 'edit_price'), false);
    assert.equal(can('trustee_readonly', 'download_report'), true);
    assert.equal(can('volunteer', 'bulk_upload'), true);
    assert.equal(can('volunteer', 'approve'), false);
    assert.equal(can('shop_manager', 'reprice'), true);
    assert.equal(can('shop_manager', 'change_role'), false);
    assert.equal(can('hq_admin', 'change_role'), true);
    const shops = [
      { id: 'bristol', name: 'Bristol', region: 'South West' },
      { id: 'leeds', name: 'Leeds', region: 'North' },
    ];
    assert.equal(visibleShops('shop_manager', { shopId: 'bristol', region: null }, shops).length, 1);
    assert.equal(visibleShops('regional_manager', { shopId: null, region: 'North' }, shops)[0]?.id, 'leeds');
    assert.equal(visibleShops('hq_admin', { shopId: null, region: null }, shops).length, 2);
    assert.equal(visibleShops('trustee_readonly', { shopId: null, region: null }, shops).length, 2);
  });
});

describe('bulk queue', () => {
  it('continues after one item fails and respects concurrency', () => {
    let running = 0;
    let peak = 0;
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    return runBulkQueue(items, {
      concurrency: 2,
      analyse: async (item) => {
        running += 1;
        peak = Math.max(peak, running);
        await new Promise((resolve) => setTimeout(resolve, 10));
        running -= 1;
        if (item.id === 'b') throw new Error('unreadable photo');
        return { title: item.id, brand: '', description: '', priceGbp: 1 };
      },
    }).then((states) => {
      assert.equal(peak, 2);
      assert.equal(states.find((row) => row.id === 'b')?.status, 'error');
      assert.equal(states.find((row) => row.id === 'a')?.status, 'done');
      assert.equal(states.find((row) => row.id === 'c')?.status, 'done');
    });
  });
});

describe('parity migration file', () => {
  it('schedules repricing and does not claim it was applied live', () => {
    const sql = readFileSync(new URL(`../supabase/migrations/${LISTING_PARITY_MIGRATION}`, import.meta.url), 'utf8');
    assert.match(sql, /NOT applied to the live Supabase project/);
    assert.match(sql, /run_due_listing_reprices/);
    assert.match(sql, /listing-reprice-relist-hourly/);
    assert.match(sql, /cron\.schedule/);
    assert.match(sql, /hq_admin/);
    assert.match(sql, /trustee_readonly/);
    assert.match(sql, /as restrictive/);
    assert.match(sql, /gift_aid_gbp numeric\(8, 2\) generated always as \(round\(net_proceeds_gbp \* 0\.25, 2\)\) stored/);
    assert.doesNotMatch(sql, /SHOPIFY_ADMIN_TOKEN|ETSY_SHARED_SECRET|sk_live_/);
  });

  it('keeps HQ sell-through as sold divided by sold plus active', () => {
    const report = buildHqReport(
      [{ id: 'bristol', name: 'Bristol', region: 'South West' }],
      [
        { ...shop().listings[0]!, shopId: 'bristol', status: 'sold', priceGbp: 10, updatedAt: '2026-06-01T00:00:00.000Z', createdAt: '2026-05-01T00:00:00.000Z' },
        { ...shop().listings[1]!, shopId: 'bristol', status: 'active', priceGbp: 20, updatedAt: '2026-06-02T00:00:00.000Z', createdAt: '2026-05-02T00:00:00.000Z' },
      ],
      [],
      { region: 'all', shopId: 'all', from: '2026-01-01', to: '2026-12-31' },
    );
    assert.equal(report.sold, 1);
    assert.equal(report.active, 1);
    assert.equal(report.sellThrough, 50);
    assert.equal(report.revenueGbp, 10);
  });
});
