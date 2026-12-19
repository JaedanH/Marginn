import { describe, test } from 'node:test';
import { deepEqual, equal, ok } from 'node:assert/strict';
import {
  LISTING_WORKFLOW_MIGRATION,
  applyDetails,
  applyExportResult,
  applyTracking,
  approveAndAdvance,
  assignStrategy,
  builtinStrategies,
  canRetry,
  classifyEbaySell,
  createDraft,
  feedCard,
  markSold,
  migrationNotice,
  practiceNotice,
  needsAttention,
  qcQueue,
  qcRow,
  recentListings,
  relativeTime,
  removeStrategy,
  sampleWorkflow,
  saveStrategy,
  setTargetMarketplaces,
  strategySummary,
  unconnectedReason,
  validateStrategy,
  validateTracking,
  type WorkflowState,
} from '../src/listings/workflow.ts';
import { readFileSync } from 'node:fs';

const NOW = Date.parse('2026-12-17T12:00:00.000Z');

function shopState(): WorkflowState {
  return sampleWorkflow({ organisationId: 'practice-org', shopId: 'practice-shop', nowMs: NOW });
}

describe('QC queue and auto-advance', () => {
  test('queue is oldest first and the feed is newest first with live status labels', () => {
    const state = shopState();
    const queue = qcQueue(state.listings);
    deepEqual(queue.map((row) => row.id), ['sample-nike', 'sample-barbour', 'sample-ralph']);
    deepEqual(recentListings(state.listings).map((row) => row.id), [
      'sample-ralph',
      'sample-barbour',
      'sample-nike',
      'sample-levis',
      'sample-carhartt',
    ]);
    const cards = recentListings(state.listings).map(feedCard);
    equal(cards[0]?.statusLabel, 'QC');
    equal(cards.find((card) => card.id === 'sample-levis')?.statusLabel, 'Active');
    equal(cards.find((card) => card.id === 'sample-carhartt')?.statusLabel, 'Sold');
    ok(cards[0]?.priceLabel.includes('18'));
    ok(cards[0]?.priceLabel.includes('£'));
  });

  test('QC rows show the creator and a relative time', () => {
    const nike = shopState().listings.find((row) => row.id === 'sample-nike');
    ok(nike);
    const row = qcRow(nike, NOW);
    equal(row.creator, 'Tom Reid');
    equal(row.when, 'yesterday');
    const ralph = shopState().listings.find((row) => row.id === 'sample-ralph');
    ok(ralph);
    equal(qcRow(ralph, NOW).when, '20 minutes ago');
    equal(relativeTime(new Date(NOW - 2 * 3600000).toISOString(), NOW), '2 hours ago');
    equal(relativeTime(new Date(NOW - 3 * 86400000).toISOString(), NOW), '3 days ago');
  });

  test('approving a draft assigns the strategy and advances to the next pending item', () => {
    const state = shopState();
    const strategyId = builtinStrategies('practice-org')[0]?.id ?? '';
    const nike = state.listings.find((row) => row.id === 'sample-nike');
    ok(nike);
    equal(nike.status, 'qc');

    const first = approveAndAdvance(state, 'sample-nike', strategyId, '2026-12-17T12:01:00.000Z');
    ok(first.ok);
    equal(first.nextId, 'sample-barbour');
    equal(first.state.listings.find((row) => row.id === 'sample-nike')?.status, 'active');
    equal(first.state.listings.find((row) => row.id === 'sample-nike')?.strategyId, strategyId);
    equal(first.state.listings.find((row) => row.id === 'sample-nike')?.specifics.format, 'Buy It Now');
    equal(first.state.listings.find((row) => row.id === 'sample-nike')?.specifics.duration, 'GTC');
    equal(nike.status, 'qc');

    const second = approveAndAdvance(first.state, 'sample-barbour', strategyId, '2026-12-17T12:02:00.000Z');
    ok(second.ok);
    equal(second.nextId, 'sample-ralph');

    const third = approveAndAdvance(second.state, 'sample-ralph', strategyId, '2026-12-17T12:03:00.000Z');
    ok(third.ok);
    equal(third.nextId, null);
    equal(qcQueue(third.state.listings).length, 0);
  });

  test('approving the newest draft continues with the oldest item still waiting', () => {
    const state = shopState();
    const strategyId = state.strategies.find((row) => row.kind === 'bin_gtc')?.id ?? '';
    const result = approveAndAdvance(state, 'sample-ralph', strategyId, '2026-12-17T12:01:00.000Z');
    ok(result.ok);
    equal(result.nextId, 'sample-nike');
  });

  test('approval without a strategy does not change the queue', () => {
    const state = shopState();
    const result = approveAndAdvance(state, 'sample-nike', 'missing-strategy', '2026-12-17T12:01:00.000Z');
    equal(result.ok, false);
    if (!result.ok) ok(result.error.includes('strategy'));
    equal(state.listings.find((row) => row.id === 'sample-nike')?.status, 'qc');
    equal(qcQueue(state.listings).length, 3);
  });

  test('an active listing cannot be approved again', () => {
    const state = shopState();
    const strategyId = state.strategies[0]?.id ?? '';
    const result = approveAndAdvance(state, 'sample-levis', strategyId, '2026-12-17T12:01:00.000Z');
    equal(result.ok, false);
  });
});

describe('selling strategy templates', () => {
  test('built-in presets cover Buy It Now GTC, repricing, and custom', () => {
    const presets = builtinStrategies('org-1');
    deepEqual(presets.map((row) => row.kind), ['bin_gtc', 'reprice_relist', 'custom']);
    equal(strategySummary(presets[0]!), "Buy It Now · Good 'Til Cancelled");
    ok(strategySummary(presets[1]!).includes('7 days'));
    ok(strategySummary(presets[1]!).includes('30 days'));
    const state = shopState();
    const preset = state.strategies.find((row) => row.kind === 'bin_gtc');
    ok(preset);
    const blocked = removeStrategy(state, preset.id);
    equal(blocked.ok, false);
    const edited = saveStrategy(state, { ...preset, name: 'Renamed' });
    equal(edited.ok, false);
  });

  test('a shop can save a reprice template and a custom template, and remove the custom one', () => {
    let state = shopState();
    const reprice = validateStrategy({
      id: 'strategy-weekend',
      organisationId: 'practice-org',
      name: 'Weekend reprice',
      kind: 'reprice_relist',
      repriceEveryDays: 14,
      relistEveryDays: 30,
      priceStepPct: 5,
      notes: 'Used for slow trainers.',
    });
    ok(reprice.ok);
    if (!reprice.ok) return;
    const saved = saveStrategy(state, reprice.strategy);
    ok(saved.ok);
    if (!saved.ok) return;
    state = saved.state;
    ok(state.strategies.some((row) => row.name === 'Weekend reprice'));

    const missingCadence = validateStrategy({
      id: 'bad',
      organisationId: 'practice-org',
      name: 'Broken',
      kind: 'reprice_relist',
      repriceEveryDays: 0,
      relistEveryDays: 30,
      priceStepPct: 80,
      notes: '',
    });
    equal(missingCadence.ok, false);

    const custom = validateStrategy({
      id: 'strategy-notes',
      organisationId: 'practice-org',
      name: 'Window display',
      kind: 'custom',
      repriceEveryDays: 7,
      relistEveryDays: 7,
      priceStepPct: 10,
      notes: 'Hold for the Saturday window, then list on eBay only.',
    });
    ok(custom.ok);
    if (!custom.ok) return;
    equal(custom.strategy.repriceEveryDays, null);
    const withCustom = saveStrategy(state, custom.strategy);
    ok(withCustom.ok);
    if (!withCustom.ok) return;
    const renamed = saveStrategy(withCustom.state, { ...custom.strategy, name: 'Saturday window' });
    ok(renamed.ok);
    if (!renamed.ok) return;
    equal(renamed.state.strategies.find((row) => row.id === 'strategy-notes')?.name, 'Saturday window');
    const removed = removeStrategy(renamed.state, 'strategy-notes');
    ok(removed.ok);
    if (!removed.ok) return;
    equal(removed.state.strategies.some((row) => row.id === 'strategy-notes'), false);

    const emptyCustom = validateStrategy({
      id: 'empty',
      organisationId: 'practice-org',
      name: 'No plan',
      kind: 'custom',
      repriceEveryDays: null,
      relistEveryDays: null,
      priceStepPct: null,
      notes: ' ',
    });
    equal(emptyCustom.ok, false);
  });
});

describe('internal tracking fields', () => {
  test('sample stock carries cost, source, shelf, batch, SKU, Gift Aid, and shop code', () => {
    const barbour = shopState().listings.find((row) => row.id === 'sample-barbour');
    ok(barbour);
    equal(barbour.tracking.costGbp, 0);
    equal(barbour.tracking.source, 'Donation');
    equal(barbour.tracking.shelfLocation, 'Rail A3');
    equal(barbour.tracking.batch, 'BAG-14');
    equal(barbour.tracking.sku, 'SH-A3-014');
    equal(barbour.tracking.giftAidEligible, true);
    equal(barbour.tracking.giftAidReference, 'GA-2026-014');
    equal(barbour.tracking.shopCode, 'BRI-01');
    const nike = shopState().listings.find((row) => row.id === 'sample-nike');
    equal(nike?.tracking.source, 'Vinted');
    equal(shopState().listings.find((row) => row.id === 'sample-carhartt')?.tracking.source, 'Car Boot');
  });

  test('rejects a negative cost, a Gift Aid flag without a reference, and an invalid shop code', () => {
    const listing = shopState().listings[0]!;
    const negative = applyTracking(listing, { ...listing.tracking, costGbp: -1 }, '2026-12-17T12:00:00.000Z');
    equal(negative.ok, false);
    const gift = validateTracking({
      ...listing.tracking,
      giftAidEligible: true,
      giftAidReference: ' ',
    });
    equal(gift.ok, false);
    if (!gift.ok) ok(gift.error.includes('Gift Aid'));
    const shop = validateTracking({ ...listing.tracking, giftAidEligible: false, shopCode: 'BRI 01' });
    equal(shop.ok, false);
    const sku = validateTracking({ ...listing.tracking, giftAidEligible: false, sku: 'SH A3' });
    equal(sku.ok, false);
    const saved = applyTracking(listing, {
      costGbp: 12.5,
      source: 'Donation',
      shelfLocation: 'Bin 4',
      batch: 'BAG-20',
      sku: 'SH-B4-001',
      giftAidEligible: true,
      giftAidReference: 'GA-20',
      shopCode: 'BRI-02',
    }, '2026-12-17T12:05:00.000Z');
    ok(saved.ok);
    if (!saved.ok) return;
    equal(saved.listing.tracking.costGbp, 12.5);
    equal(saved.listing.tracking.shelfLocation, 'Bin 4');
    equal(saved.listing.tracking.shopCode, 'BRI-02');
    equal(saved.listing.updatedAt, '2026-12-17T12:05:00.000Z');
  });

  test('detail edits keep marketplace specifics beside the internal fields', () => {
    const listing = shopState().listings.find((row) => row.id === 'sample-barbour')!;
    const edited = applyDetails(listing, {
      title: 'Barbour Bedale wax jacket',
      description: 'Updated description',
      priceGbp: 48,
      specifics: { ...listing.specifics, size: 'L', condition: 'Fair' },
    }, '2026-12-17T12:06:00.000Z');
    ok(edited.ok);
    if (!edited.ok) return;
    equal(edited.listing.priceGbp, 48);
    equal(edited.listing.specifics.size, 'L');
    equal(edited.listing.tracking.sku, listing.tracking.sku);
  });
});

describe('marketplace export status and retry', () => {
  test('selecting targets queues eBay and marks unconnected marketplaces honestly', () => {
    const listing = shopState().listings.find((row) => row.id === 'sample-ralph')!;
    const selected = setTargetMarketplaces(listing, ['ebay', 'depop', 'etsy', 'facebook'], '2026-12-17T12:07:00.000Z');
    ok(selected.ok);
    if (!selected.ok) return;
    const ebay = selected.listing.exports.find((row) => row.marketplace === 'ebay');
    equal(ebay?.status, 'pending');
    for (const marketplace of ['depop', 'etsy', 'facebook'] as const) {
      const row = selected.listing.exports.find((item) => item.marketplace === marketplace);
      equal(row?.status, 'not_connected');
      equal(row?.failureReason, unconnectedReason(marketplace));
      ok(row?.failureReason?.includes('Nothing was posted'));
    }
    equal(selected.listing.exports.some((row) => row.marketplace === 'vinted'), false);
  });

  test('a failed eBay export can be retried, and a successful export cannot', () => {
    const listing = shopState().listings.find((row) => row.id === 'sample-nike')!;
    equal(listing.exports[0]?.status, 'failed');
    equal(canRetry(listing, 'ebay').ok, true);
    const retried = applyExportResult(listing, 'ebay', {
      status: 'exported',
      externalId: 'sandbox-2002',
      failureReason: null,
    }, '2026-12-17T12:08:00.000Z');
    ok(retried.ok);
    if (!retried.ok) return;
    equal(retried.listing.exports[0]?.status, 'exported');
    equal(retried.listing.exports[0]?.externalId, 'sandbox-2002');
    equal(retried.listing.exports[0]?.failureReason, null);
    equal(listing.exports[0]?.status, 'failed');
    const again = applyExportResult(retried.listing, 'ebay', {
      status: 'exported',
      externalId: 'sandbox-2003',
      failureReason: null,
    }, '2026-12-17T12:09:00.000Z');
    equal(again.ok, false);
  });

  test('retrying a marketplace with no official API stays not connected', () => {
    const listing = shopState().listings.find((row) => row.id === 'sample-barbour')!;
    const vinted = listing.exports.find((row) => row.marketplace === 'vinted');
    equal(vinted?.status, 'not_connected');
    const retried = applyExportResult(listing, 'vinted', {
      status: 'not_connected',
      failureReason: unconnectedReason('vinted'),
      externalId: null,
    }, '2026-12-17T12:10:00.000Z');
    ok(retried.ok);
    if (!retried.ok) return;
    equal(retried.listing.exports.find((row) => row.marketplace === 'vinted')?.status, 'not_connected');
    equal(retried.listing.exports.find((row) => row.marketplace === 'ebay')?.status, 'pending');
  });

  test('classifies the official eBay Sell result without treating a refusal as published', () => {
    deepEqual(classifyEbaySell({
      mode: 'sandbox',
      published: true,
      listingId: 'offer-1',
      note: 'Published',
    }), { status: 'exported', externalId: 'offer-1', failureReason: null });
    const unconfigured = classifyEbaySell({
      mode: 'unconfigured',
      published: false,
      listingId: '',
      note: 'eBay sandbox is not connected. Nothing was published and nothing was scraped.',
    });
    equal(unconfigured.status, 'not_connected');
    const refused = classifyEbaySell({
      mode: 'sandbox',
      published: false,
      listingId: '',
      note: 'Inventory item failed (400).',
    });
    equal(refused.status, 'failed');
    equal(refused.failureReason, 'Inventory item failed (400).');
  });

  test('an exported marketplace cannot be removed, and attention lists failures', () => {
    const state = shopState();
    const live = state.listings.find((row) => row.id === 'sample-levis')!;
    const removed = setTargetMarketplaces(live, [], '2026-12-17T12:11:00.000Z');
    equal(removed.ok, false);
    const attention = needsAttention(state.listings);
    equal(attention.qcCount, 3);
    equal(attention.qcPreviews.length, 3);
    equal(attention.qcPreviews[0]?.id, 'sample-nike');
    ok(attention.failureCount >= 2);
    ok(attention.failures.some((row) => row.listingId === 'sample-nike' && row.status === 'failed' && row.marketplace === 'ebay'));
    ok(attention.failures.some((row) => row.listingId === 'sample-barbour' && row.status === 'not_connected'));
  });

  test('creating a real draft drops practice samples', () => {
    const state = shopState();
    const created = createDraft(state, {
      id: 'draft-1',
      organisationId: 'practice-org',
      shopId: 'practice-shop',
      title: 'Waxed cap',
      priceGbp: 8,
      brand: 'Barbour',
      createdByName: 'Amina Shah',
      now: '2026-12-17T12:12:00.000Z',
    });
    ok(created.ok);
    if (!created.ok) return;
    equal(created.listing.status, 'qc');
    equal(created.state.listings.some((row) => row.sample), false);
    equal(created.state.listings[0]?.id, 'draft-1');
    equal(qcQueue(created.state.listings).length, 1);
  });

  test('the migration notice names the file and does not claim the live database was changed', () => {
    ok(migrationNotice().includes(LISTING_WORKFLOW_MIGRATION));
    ok(migrationNotice().toLowerCase().includes('not in this database'));
  });

  test('the practice notice does not tell people to apply the listing workflow migration', () => {
    ok(!practiceNotice().includes(LISTING_WORKFLOW_MIGRATION));
    ok(!practiceNotice().toLowerCase().includes('apply migration'));
  });

  test('a strategy can be saved on a draft before approval, and only an active listing can be marked sold', () => {
    const state = shopState();
    const ralph = state.listings.find((row) => row.id === 'sample-ralph')!;
    const strategy = state.strategies.find((row) => row.kind === 'reprice_relist')!;
    const assigned = assignStrategy(ralph, strategy.id, state.strategies, '2026-12-17T12:20:00.000Z');
    ok(assigned.ok);
    if (!assigned.ok) return;
    equal(assigned.listing.status, 'qc');
    equal(assigned.listing.strategyId, strategy.id);
    ok(assigned.listing.specifics.duration.includes('30'));
    const soldTooSoon = markSold(assigned.listing, '2026-12-17T12:21:00.000Z');
    equal(soldTooSoon.ok, false);
    const live = state.listings.find((row) => row.id === 'sample-levis')!;
    const sold = markSold(live, '2026-12-17T12:22:00.000Z');
    ok(sold.ok);
    if (!sold.ok) return;
    equal(sold.listing.status, 'sold');
    equal(live.status, 'active');
  });

  test('remote column names in the client match the migration', () => {
    const sql = readFileSync(new URL('../supabase/migrations/20261217120000_listing_workflow.sql', import.meta.url), 'utf8');
    const client = readFileSync(new URL('../src/listings/remote.ts', import.meta.url), 'utf8');
    const columns = [
      'organisation_id',
      'shop_id',
      'title',
      'description',
      'price_gbp',
      'photo_urls',
      'workflow_status',
      'cost_gbp',
      'shelf_location',
      'batch',
      'sku',
      'gift_aid_eligible',
      'gift_aid_reference',
      'shop_code',
      'strategy_id',
      'marketplace_specifics',
      'created_by_name',
      'approved_at',
      'failure_reason',
      'external_id',
      'reprice_every_days',
      'relist_every_days',
      'price_step_pct',
      'builtin',
    ];
    for (const column of columns) {
      ok(sql.includes(column), column);
      ok(client.includes(column), column);
    }
    ok(sql.includes('charity_workflow_listings'));
    ok(sql.includes('charity_listing_exports'));
    ok(sql.includes('charity_selling_strategies'));
    ok(client.includes('charity_listing_exports'));
  });
});
