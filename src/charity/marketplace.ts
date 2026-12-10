import type { PostageLabelRecord } from './postage';
import { CATEGORY_LABELS, CONDITION_LABELS, formatGbp, type ShopCategory, type ShopCondition } from './pricingGuide';
import { loadPractice, updatePractice, type PracticeMarketplaceListing } from './practiceStore';

export const DEFAULT_COMMISSION_RATE = 0.06;
export const DEFAULT_POSTAGE_GBP = 3.95;

export function clampCommission(rate: number): number {
  if (!Number.isFinite(rate)) return DEFAULT_COMMISSION_RATE;
  return Math.min(0.08, Math.max(0.05, Math.round(rate * 1000) / 1000));
}

export function draftListing(input: {
  brand: string;
  category: ShopCategory | '';
  condition: ShopCondition | '';
  sizeLabel: string;
  style: string;
  shopName: string;
  town: string;
  askingGbp: number | null;
  creatorRole?: 'brand' | 'author';
  formatLabel?: string;
  priceNote?: string;
}): { title: string; description: string; priceGbp: number } {
  const category = input.category ? CATEGORY_LABELS[input.category] : 'Item';
  const condition = input.condition ? CONDITION_LABELS[input.condition] : '';
  const brand = input.brand.trim();
  const style = input.style.trim();
  const shop = input.shopName.trim() || 'the charity shop';
  const place = input.town.trim() ? `${shop} in ${input.town.trim()}` : shop;
  const role = input.creatorRole ?? 'brand';
  const titleParts = role === 'author'
    ? [style || category, brand ? `by ${brand}` : '', input.formatLabel ?? '', condition, 'charity shop']
    : [brand, category, style, input.sizeLabel.trim() ? `size ${input.sizeLabel.trim()}` : '', condition, 'charity shop'];
  let title = titleParts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  if (title.length > 80) {
    title = titleParts.filter((part) => part && part !== 'charity shop').join(' ').replace(/\s+/g, ' ').trim();
  }
  title = (title || category).slice(0, 80).trim();
  const facts = [
    role === 'author' ? `Author: ${brand || 'Unknown'}` : `Brand: ${brand || 'Unbranded'}`,
    role === 'author' && style ? `Title: ${style}` : '',
    `Category: ${category}`,
    input.formatLabel ? `Format: ${input.formatLabel}` : '',
    condition ? `Condition: ${condition}` : '',
    input.sizeLabel.trim() ? `Size: ${input.sizeLabel.trim()}` : '',
  ].filter(Boolean);
  const description = [
    facts.join('\n'),
    `From ${place}, a UK charity shop. The sale supports the charity.`,
    input.priceNote?.trim() || 'Suggested price is the shop’s figure for this draft.',
  ].join('\n\n');
  return {
    title,
    description,
    priceGbp: input.askingGbp != null && input.askingGbp > 0 ? input.askingGbp : 0,
  };
}

/** Title, description, and suggested price for a volunteer to paste into Vinted or Depop. */
export function listingClipboard(input: { title: string; description: string; priceGbp: number }): string {
  const price = Number.isFinite(input.priceGbp) ? formatGbp(input.priceGbp) : '£0';
  return [input.title.trim(), '', input.description.trim(), '', `Suggested price: ${price}`].join('\n');
}

export function attachEbayResult(id: string, published: boolean, listingId: string): void {
  if (!published || !listingId) return;
  updatePractice((state) => {
    const row = state.listings.find((item) => item.id === id);
    if (!row) return;
    row.ebayStatus = 'sandbox_published';
    row.ebayListingId = listingId;
  });
}

export function listPracticeItem(input: {
  title: string;
  description: string;
  priceGbp: number;
  condition: string;
  sizeLabel: string;
  category: string;
  brand: string;
}): PracticeMarketplaceListing {
  const state = loadPractice();
  const shop = state.shops.find((row) => row.id === state.activeShopId) ?? state.shops[0];
  const listing: PracticeMarketplaceListing = {
    id: crypto.randomUUID(),
    title: input.title.trim(),
    description: input.description.trim(),
    priceGbp: input.priceGbp,
    condition: input.condition,
    sizeLabel: input.sizeLabel,
    category: input.category,
    brand: input.brand,
    shopName: shop?.name ?? 'Practice shop',
    town: shop?.town ?? '',
    status: 'listed',
    fulfilment: 'none',
    trackingNumber: '',
    collectionCode: '',
    ebayStatus: 'not_connected',
    ebayListingId: '',
    postageGbp: shop?.postageGbp ?? DEFAULT_POSTAGE_GBP,
    createdAt: new Date().toISOString(),
    labelStatus: 'none',
    postageLabel: null,
  };
  updatePractice((next) => {
    next.listings.unshift(listing);
  });
  return listing;
}

export function practiceListings(status?: PracticeMarketplaceListing['status']): PracticeMarketplaceListing[] {
  const rows = loadPractice().listings.filter((row) => row.status !== 'withdrawn');
  return status ? rows.filter((row) => row.status === status) : rows;
}

export function practiceListing(id: string): PracticeMarketplaceListing | null {
  return loadPractice().listings.find((row) => row.id === id) ?? null;
}

export function reservePracticeListing(id: string): PracticeMarketplaceListing {
  let updated: PracticeMarketplaceListing | null = null;
  updatePractice((state) => {
    const row = state.listings.find((item) => item.id === id);
    if (!row || row.status !== 'listed') throw new Error('This listing is not available to reserve.');
    row.status = 'reserved';
    row.fulfilment = 'collect';
    row.collectionCode = String(Math.floor(100000 + Math.random() * 900000));
    row.ebayStatus = 'not_connected';
    updated = { ...row };
  });
  if (!updated) throw new Error('Listing not found');
  return updated;
}

export function buyPracticeListing(id: string): PracticeMarketplaceListing {
  let updated: PracticeMarketplaceListing | null = null;
  updatePractice((state) => {
    const row = state.listings.find((item) => item.id === id);
    if (!row || row.status !== 'listed') throw new Error('This listing is not available to buy.');
    row.status = 'sold';
    row.fulfilment = 'post';
    row.ebayStatus = 'not_connected';
    updated = { ...row };
  });
  if (!updated) throw new Error('Listing not found');
  return updated;
}

export function markPracticePosted(id: string, tracking: string): void {
  updatePractice((state) => {
    const row = state.listings.find((item) => item.id === id);
    if (!row) return;
    row.trackingNumber = tracking.trim();
    row.fulfilment = 'post';
    if (row.labelStatus !== 'ready_to_dispatch') row.labelStatus = row.trackingNumber ? 'dispatched' : row.labelStatus;
  });
}

export function attachPostageLabel(base: PracticeMarketplaceListing, label: PostageLabelRecord): void {
  updatePractice((state) => {
    const existing = state.listings.find((item) => item.id === base.id);
    const next: PracticeMarketplaceListing = {
      ...(existing ?? base),
      status: 'sold',
      fulfilment: 'post',
      trackingNumber: label.trackingNumber,
      labelStatus: 'ready_to_dispatch',
      postageLabel: label,
    };
    if (existing) Object.assign(existing, next);
    else state.listings.unshift(next);
  });
}

export function markPracticeDispatched(id: string): void {
  updatePractice((state) => {
    const row = state.listings.find((item) => item.id === id);
    if (!row) return;
    row.status = 'sold';
    row.fulfilment = 'post';
    row.labelStatus = 'dispatched';
  });
}

export function collectPracticeListing(id: string, code: string): void {
  updatePractice((state) => {
    const row = state.listings.find((item) => item.id === id);
    if (!row || row.collectionCode !== code.trim()) throw new Error('Collection code does not match');
    row.status = 'sold';
    row.fulfilment = 'collect';
  });
}
