import { bundlePricing, sumOfParts } from './pricing.ts';
import { slotForCategory, type OutfitSlot } from './slots.ts';
import type { BundleComponent, BundleStatus, OutfitBundle } from './types.ts';

export interface ListingLike {
  id: string;
  title: string;
  priceGbp: number;
  photoUrls: string[];
  status: string;
  specifics: { category: string; size: string; brand: string };
  heldByBundleId?: string | null;
}

export function coverFromComponents(components: readonly BundleComponent[]): string[] {
  return components.map((row) => row.photoUrl).filter((url): url is string => Boolean(url)).slice(0, 4);
}

export function componentFromListing(listing: ListingLike, slot?: OutfitSlot | null): BundleComponent {
  const mapped = slot ?? slotForCategory(listing.specifics.category) ?? slotForCategory(listing.title);
  if (!mapped) throw new Error(`${listing.title} does not fit an outfit slot.`);
  return {
    listingId: listing.id,
    slot: mapped,
    title: listing.title,
    priceGbp: listing.priceGbp,
    photoUrl: listing.photoUrls[0] ?? null,
    category: listing.specifics.category,
    sizeLabel: listing.specifics.size,
    brand: listing.specifics.brand,
  };
}

export function priceBundle(components: readonly BundleComponent[], bundlePriceGbp: number) {
  return bundlePricing(components.map((row) => row.priceGbp), bundlePriceGbp);
}

export function createBundleDraft(input: {
  id: string;
  organisationId: string;
  shopId: string;
  shopName: string;
  town: string;
  title: string;
  description: string;
  components: BundleComponent[];
  bundlePriceGbp: number;
  now: string;
}): OutfitBundle {
  if (input.components.length < 2) throw new Error('A bundle needs at least two listings.');
  const slots = new Set(input.components.map((row) => row.slot));
  if (slots.size !== input.components.length) throw new Error('Each outfit slot can hold one listing.');
  const pricing = priceBundle(input.components, input.bundlePriceGbp);
  return {
    id: input.id,
    organisationId: input.organisationId,
    shopId: input.shopId,
    shopName: input.shopName,
    town: input.town,
    title: input.title.trim(),
    description: input.description.trim(),
    components: input.components,
    sumOfPartsGbp: pricing.sumOfPartsGbp,
    bundlePriceGbp: pricing.bundlePriceGbp,
    coverPhotoUrls: coverFromComponents(input.components),
    status: 'draft',
    attentionReason: null,
    collectionCode: '',
    publishedAt: null,
    createdAt: input.now,
    updatedAt: input.now,
  };
}

export function publishBundle(bundle: OutfitBundle, listings: readonly ListingLike[], now: string): OutfitBundle {
  if (bundle.status !== 'draft' && bundle.status !== 'unpublished') {
    throw new Error('Only a draft or unpublished bundle can be published.');
  }
  if (bundle.components.length < 2) throw new Error('A bundle needs at least two listings.');
  for (const component of bundle.components) {
    const listing = listings.find((row) => row.id === component.listingId);
    if (!listing || listing.status !== 'active') {
      throw new Error(`${component.title} is not an active listing.`);
    }
    if (listing.heldByBundleId && listing.heldByBundleId !== bundle.id) {
      throw new Error(`${component.title} is already held in another bundle.`);
    }
  }
  const pricing = priceBundle(bundle.components, bundle.bundlePriceGbp);
  return {
    ...bundle,
    sumOfPartsGbp: pricing.sumOfPartsGbp,
    bundlePriceGbp: pricing.bundlePriceGbp,
    coverPhotoUrls: coverFromComponents(bundle.components),
    status: 'published',
    attentionReason: null,
    publishedAt: now,
    updatedAt: now,
  };
}

export function reserveBundle(
  bundle: OutfitBundle,
  listings: readonly ListingLike[],
  collectionCode: string,
  now: string,
): { bundle: OutfitBundle; heldListingIds: string[] } {
  if (bundle.status !== 'published') throw new Error('Bundle is not available.');
  for (const component of bundle.components) {
    const listing = listings.find((row) => row.id === component.listingId);
    if (!listing || listing.status !== 'active') throw new Error('A component is no longer available.');
    if (listing.heldByBundleId && listing.heldByBundleId !== bundle.id) {
      throw new Error('A component is no longer available.');
    }
  }
  return {
    bundle: {
      ...bundle,
      status: 'reserved',
      collectionCode,
      updatedAt: now,
    },
    heldListingIds: bundle.components.map((row) => row.listingId),
  };
}

export function sellBundle(bundle: OutfitBundle, now: string): { bundle: OutfitBundle; soldListingIds: string[] } {
  if (bundle.status !== 'published' && bundle.status !== 'reserved') {
    throw new Error('Only a published or reserved bundle can be sold.');
  }
  return {
    bundle: { ...bundle, status: 'sold', attentionReason: null, updatedAt: now },
    soldListingIds: bundle.components.map((row) => row.listingId),
  };
}

/** A component sold on its own: unpublish the bundle and flag the attention queue. */
export function onComponentSold(
  bundles: readonly OutfitBundle[],
  listingId: string,
  now: string,
): { bundles: OutfitBundle[]; releasedListingIds: string[] } {
  const released = new Set<string>();
  const next = bundles.map((bundle) => {
    if (!bundle.components.some((row) => row.listingId === listingId)) return bundle;
    if (bundle.status === 'sold') return bundle;
    for (const component of bundle.components) {
      if (component.listingId !== listingId) released.add(component.listingId);
    }
    const status: BundleStatus = bundle.status === 'draft' ? 'draft' : 'unpublished';
    return {
      ...bundle,
      status,
      attentionReason: 'A component sold separately. The bundle was unpublished.',
      collectionCode: '',
      updatedAt: now,
    };
  });
  return { bundles: next, releasedListingIds: [...released] };
}

export function bundleAttention(bundles: readonly OutfitBundle[]): OutfitBundle[] {
  return bundles.filter((bundle) => Boolean(bundle.attentionReason));
}

export function assistedBundleClipboard(bundle: OutfitBundle): string {
  const lines = bundle.components.map((row) => `- ${row.title} · £${row.priceGbp.toFixed(2)}`);
  return [
    bundle.title,
    '',
    bundle.description || bundle.title,
    '',
    `Bundle price: £${bundle.bundlePriceGbp.toFixed(2)}`,
    `Sum of parts: £${bundle.sumOfPartsGbp.toFixed(2)}`,
    `Discount: £${(bundle.sumOfPartsGbp - bundle.bundlePriceGbp).toFixed(2)}`,
    '',
    'Includes:',
    ...lines,
  ].join('\n');
}

export function assistedBundleCsv(bundle: OutfitBundle): string {
  const header = ['title', 'description', 'bundle_price_gbp', 'sum_of_parts_gbp', 'components'];
  const values = [
    bundle.title,
    bundle.description,
    bundle.bundlePriceGbp.toFixed(2),
    bundle.sumOfPartsGbp.toFixed(2),
    bundle.components.map((row) => row.title).join(' | '),
  ].map((value) => {
    const text = String(value ?? '');
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  });
  return `${header.join(',')}\n${values.join(',')}\n`;
}

export function refreshBundleSum(bundle: OutfitBundle): OutfitBundle {
  return { ...bundle, sumOfPartsGbp: sumOfParts(bundle.components.map((row) => row.priceGbp)) };
}
