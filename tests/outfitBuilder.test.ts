import { describe, test } from 'node:test';
import { equal, throws, deepEqual, ok } from 'node:assert/strict';
import { bundlePricing, outfitTotal } from '../src/outfits/pricing.ts';
import {
  createBundleDraft,
  onComponentSold,
  publishBundle,
  reserveBundle,
  sellBundle,
} from '../src/outfits/bundles.ts';
import { reserveOutfitItems } from '../src/outfits/reserveOutfit.ts';
import { suggestComplementary } from '../src/outfits/suggest.ts';
import { slotForCategory } from '../src/outfits/slots.ts';
import type { OutfitPiece } from '../src/outfits/types.ts';
import type { ReservationRecord, ReserveRules } from '../src/charity/reserveRules.ts';

const RULES: ReserveRules = {
  holdDepositPercent: 10,
  graceWindowHours: 24,
  maxConcurrentReserves: 2,
};

function piece(partial: Partial<OutfitPiece> & Pick<OutfitPiece, 'id' | 'title' | 'category'>): OutfitPiece {
  return {
    source: 'rail',
    slot: slotForCategory(partial.category),
    brand: '',
    style: '',
    sizeLabel: 'M',
    colour: null,
    priceGbp: 10,
    shopId: 'shop-1',
    shopName: 'Harbourside',
    town: 'Bristol',
    photoUrl: null,
    reserved: false,
    practice: true,
    ...partial,
  };
}

describe('bundle pricing', () => {
  test('shows the sum of parts and the bundle discount', () => {
    const priced = bundlePricing([18, 22, 16], 48);
    equal(priced.sumOfPartsGbp, 56);
    equal(priced.bundlePriceGbp, 48);
    equal(priced.discountGbp, 8);
    equal(priced.discountPercent, 14.3);
    equal(outfitTotal([18, 22, 16]), 56);
  });

  test('rejects a bundle price above the sum of parts', () => {
    throws(() => bundlePricing([10, 12], 30), /sum of parts/);
  });
});

describe('reserve all outfit pieces', () => {
  test('places a hold on every piece using each shop reserve rules', () => {
    const shirt = piece({ id: 'shirt', title: 'Navy shirt', category: 'shirt', priceGbp: 20 });
    const jeans = piece({ id: 'jeans', title: 'Jeans', category: 'jeans', priceGbp: 30, shopId: 'shop-2', shopName: 'Eastgate' });
    const result = reserveOutfitItems({
      items: [
        { piece: shirt, rules: RULES },
        { piece: jeans, rules: { holdDepositPercent: 0, graceWindowHours: 12, maxConcurrentReserves: 1 } },
      ],
      existing: [],
      now: Date.parse('2026-12-19T12:00:00Z'),
      idFor: (id) => `res-${id}`,
    });
    equal(result.holds.length, 2);
    equal(result.holds[0]?.depositGbp, 2);
    equal(result.holds[0]?.balanceDueGbp, 20);
    equal(result.holds[0]?.status, 'reserved_grace');
    equal(result.holds[1]?.depositGbp, 0);
    equal(result.holds[1]?.status, 'reserved_grace');
    equal(result.reservations.length, 2);
  });

  test('does not reserve when a shop has not configured its rules', () => {
    const shirt = piece({ id: 'shirt', title: 'Navy shirt', category: 'shirt' });
    throws(
      () => reserveOutfitItems({
        items: [{ piece: shirt, rules: { holdDepositPercent: null, graceWindowHours: null, maxConcurrentReserves: null } }],
        existing: [] as ReservationRecord[],
        now: Date.now(),
        idFor: () => 'res-1',
      }),
      /deposit percentage/,
    );
  });
});

describe('component sold handling', () => {
  const listings = [
    { id: 'list-top', title: 'Oxford shirt', priceGbp: 18, photoUrls: ['shirt'], status: 'active', specifics: { category: 'Shirt', size: 'M', brand: 'Uniqlo' } },
    { id: 'list-jeans', title: '501 jeans', priceGbp: 22, photoUrls: ['jeans'], status: 'active', specifics: { category: 'Jeans', size: 'W32', brand: "Levi's" } },
  ];

  test('selling a bundle marks every component sold', () => {
    const draft = createBundleDraft({
      id: 'bundle-1',
      organisationId: 'org-1',
      shopId: 'shop-1',
      shopName: 'Harbourside',
      town: 'Bristol',
      title: 'Weekend look',
      description: 'Shirt and jeans',
      components: listings.map((row) => ({
        listingId: row.id,
        slot: slotForCategory(row.specifics.category)!,
        title: row.title,
        priceGbp: row.priceGbp,
        photoUrl: row.photoUrls[0] ?? null,
        category: row.specifics.category,
        sizeLabel: row.specifics.size,
        brand: row.specifics.brand,
      })),
      bundlePriceGbp: 36,
      now: '2026-12-19T12:00:00.000Z',
    });
    equal(draft.sumOfPartsGbp, 40);
    const published = publishBundle(draft, listings, '2026-12-19T12:01:00.000Z');
    const reserved = reserveBundle(published, listings, '123456', '2026-12-19T12:02:00.000Z');
    deepEqual(reserved.heldListingIds, ['list-top', 'list-jeans']);
    const sold = sellBundle(reserved.bundle, '2026-12-19T12:03:00.000Z');
    equal(sold.bundle.status, 'sold');
    deepEqual(sold.soldListingIds, ['list-top', 'list-jeans']);
  });

  test('a component sold separately unpublishes the bundle and flags attention', () => {
    const draft = createBundleDraft({
      id: 'bundle-2',
      organisationId: 'org-1',
      shopId: 'shop-1',
      shopName: 'Harbourside',
      town: 'Bristol',
      title: 'Denim look',
      description: '',
      components: listings.map((row) => ({
        listingId: row.id,
        slot: slotForCategory(row.specifics.category)!,
        title: row.title,
        priceGbp: row.priceGbp,
        photoUrl: row.photoUrls[0] ?? null,
        category: row.specifics.category,
        sizeLabel: row.specifics.size,
        brand: row.specifics.brand,
      })),
      bundlePriceGbp: 38,
      now: '2026-12-19T12:00:00.000Z',
    });
    const published = publishBundle(draft, listings, '2026-12-19T12:01:00.000Z');
    const flagged = onComponentSold([published], 'list-jeans', '2026-12-19T13:00:00.000Z');
    equal(flagged.bundles[0]?.status, 'unpublished');
    equal(flagged.bundles[0]?.attentionReason, 'A component sold separately. The bundle was unpublished.');
    deepEqual(flagged.releasedListingIds, ['list-top']);
  });
});

describe('rule-based suggestions', () => {
  test('prefers a complementary slot with the same size and colour', () => {
    const shirt = piece({ id: 'shirt', title: 'Navy oxford shirt', category: 'shirt', style: 'oxford', colour: 'navy', sizeLabel: 'M' });
    const jeans = piece({ id: 'jeans', title: 'Navy jeans', category: 'jeans', colour: 'navy', sizeLabel: 'M', priceGbp: 14 });
    const other = piece({ id: 'book', title: 'Paperback', category: 'book', slot: null, sizeLabel: '' });
    const suggestions = suggestComplementary([shirt, jeans, other], { top: shirt });
    equal(suggestions[0]?.piece.id, 'jeans');
    ok(suggestions[0]?.reason.includes('same size'));
    equal(suggestions.some((row) => row.piece.id === 'book'), false);
  });
});
