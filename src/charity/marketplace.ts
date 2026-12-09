import { CATEGORY_LABELS, type ShopCategory, type ShopCondition } from './pricingGuide';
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
}): { title: string; description: string; priceGbp: number } {
  const category = input.category ? CATEGORY_LABELS[input.category] : 'Clothing';
  const brand = input.brand.trim();
  const title = [brand, category, input.style.trim()].filter(Boolean).join(' ').slice(0, 80);
  const bits = [
    brand ? `${brand} ${category.toLowerCase()}.` : `${category}.`,
    input.condition ? `Condition: ${input.condition}.` : '',
    input.sizeLabel ? `Size ${input.sizeLabel}.` : '',
    input.town ? `From ${input.shopName} in ${input.town}.` : `From ${input.shopName}.`,
    'In-store collection or posted. The shop can edit this draft before it is listed.',
  ];
  return {
    title: title || category,
    description: bits.filter(Boolean).join(' '),
    priceGbp: input.askingGbp != null && input.askingGbp > 0 ? input.askingGbp : 0,
  };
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
