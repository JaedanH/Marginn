import type { OnlineReason, OnlineValueSource } from '../priceAdvice';
import type { ShopCategory, ShopCondition } from '../pricingGuide';
import { clampRatio } from './pricing';
import type { MediaRecord } from './mediaLookup';

const CONDITION_FACTOR: Record<ShopCondition, number> = {
  good: 1,
  fair: 0.75,
  worn: 0.5,
};

export interface MediaQuote {
  onlineValueGbp: number;
  onlineOrigin: 'ebay-active' | 'seed';
  railGbp: number;
  recommendedGbp: number;
  premiumGbp: number;
  sendOnline: boolean;
  thresholdGbp: number;
  label: string;
  onlineReason: OnlineReason | null;
  onlineValueSource: Extract<OnlineValueSource, 'live' | 'estimate'>;
  estimate: boolean;
  askingLowGbp: number | null;
  askingHighGbp: number | null;
}

export interface MediaRailDraft {
  category: ShopCategory;
  brand: string;
  style: string;
  condition: ShopCondition;
  sizeLabel: string;
  suggestedPriceGbp: number;
  lowGbp: number;
  highGbp: number;
  sendOnline: boolean;
  giftAid: boolean;
  donorReference: string;
  donorOptIn: boolean;
  onlineValueGbp: number;
  onlineOrigin: 'ebay-active' | 'seed';
  onlineReason: OnlineReason | null;
  onlineValueSource: Extract<OnlineValueSource, 'live' | 'estimate'>;
  identificationSource: 'barcode';
  imageUrl: string | null;
  barcode: string;
  mediaFormat: string;
  priceSource: 'shop_band';
}

/** UK charity-rail seed. Not a sold listing. Labelled as an estimate in the UI. */
function seedOnlineGoodGbp(record: MediaRecord): number {
  if (record.collectible && record.format === 'vinyl') return 36;
  if (record.collectible && record.format === 'game') return 32;
  if (record.collectible && record.format === 'book') return 28;
  if (record.format === 'book' && record.binding === 'hardback') return 16;
  if (record.format === 'book') return 8;
  if (record.format === 'vinyl') return 22;
  if (record.format === 'cd') return 5;
  if (record.format === 'dvd') return 6;
  if (record.format === 'game') return 14;
  return 8;
}

export function searchQueryFor(record: MediaRecord): string {
  if (record.source === 'barcode-only') return record.code;
  return [record.title, record.creator, record.formatLabel].filter(Boolean).join(' ');
}

export function resaleSearchLinks(query: string): { ebaySoldUrl: string; vintedUrl: string } {
  const q = encodeURIComponent(query.trim());
  return {
    ebaySoldUrl: `https://www.ebay.co.uk/sch/i.html?_nkw=${q}&LH_Sold=1&LH_Complete=1&LH_PrefLoc=1`,
    vintedUrl: `https://www.vinted.co.uk/catalog?search_text=${q}`,
  };
}

export function quoteMedia(input: {
  record: MediaRecord;
  condition: ShopCondition;
  ebayActiveMedianGbp: number | null;
  ebayLowGbp?: number | null;
  ebayHighGbp?: number | null;
  ebayEstimatedSold?: boolean;
  ebayCount: number;
  railRatio?: number;
  sendOnlineThresholdGbp?: number;
}): MediaQuote {
  const ratio = clampRatio(input.railRatio ?? 0.4);
  const threshold = input.sendOnlineThresholdGbp ?? 25;
  const ebay = input.ebayActiveMedianGbp != null && input.ebayCount >= 3 ? input.ebayActiveMedianGbp : null;
  const seeded = Math.max(2, Math.round(seedOnlineGoodGbp(input.record) * CONDITION_FACTOR[input.condition]));
  const online = ebay ?? seeded;
  const origin = ebay != null ? 'ebay-active' as const : 'seed' as const;
  const rail = Math.max(1, Math.round(online * ratio));
  const recommended = Math.max(rail, Math.round(online * Math.min(0.9, ratio + 0.15)));
  const premium = Math.max(recommended, Math.round(online * Math.min(0.95, ratio + 0.3)));
  const above = online >= threshold;
  const vinyl = input.record.format === 'vinyl';
  const hardback = input.record.binding === 'hardback';
  const collectible = input.record.collectible;
  const formatSignal = vinyl || hardback || collectible;
  const sendOnline = above || formatSignal;
  const signals = [
    vinyl ? 'vinyl' : '',
    hardback ? 'hardback' : '',
    collectible ? 'a collectible edition' : '',
  ].filter(Boolean);
  const flagReason = !sendOnline
    ? ''
    : signals.length > 0 && !(above && signals.length === 0)
      ? `High-value flag: ${signals.join(', ')}.`
      : `High-value flag: the figure is at least £${threshold}.`;
  const askingLowGbp = origin === 'ebay-active' && typeof input.ebayLowGbp === 'number' ? input.ebayLowGbp : null;
  const askingHighGbp = origin === 'ebay-active' && typeof input.ebayHighGbp === 'number' ? input.ebayHighGbp : null;
  const range = askingLowGbp != null && askingHighGbp != null ? `, middle half £${askingLowGbp}–£${askingHighGbp}` : '';
  const sourceLine = origin !== 'ebay-active'
    ? 'Estimated online resale. This is a UK shop-floor seed estimate, not a sold listing and not a live eBay price.'
    : input.ebayEstimatedSold
      ? `Estimated sold price${range}. About 15% below live eBay UK pre-owned asking prices. Not eBay sold history.`
      : `Online resale is the median of ${input.ebayCount} eBay active asking prices${range}. These are asking prices, not an estimated sold price.`;
  const floorLine = `Shop-floor price is ${Math.round(ratio * 100)}% of that figure, aimed at about 14 days.`;
  const choice = sendOnline
    ? 'The shop decides. Nothing is listed until you use the form.'
    : 'Under the high-value line. Save it to the shop rail.';
  const onlineReason: OnlineReason | null = !sendOnline
    ? null
    : origin === 'ebay-active' && above
      ? 'live_value'
      : 'format_signal';

  return {
    onlineValueGbp: online,
    onlineOrigin: origin,
    railGbp: rail,
    recommendedGbp: recommended,
    premiumGbp: premium,
    sendOnline,
    thresholdGbp: threshold,
    label: [input.record.sourceNote, sourceLine, floorLine, flagReason, choice].filter(Boolean).join(' '),
    onlineReason,
    onlineValueSource: origin === 'ebay-active' ? 'live' : 'estimate',
    estimate: origin === 'seed',
    askingLowGbp,
    askingHighGbp,
  };
}

export function toMediaRailDraft(input: {
  record: MediaRecord;
  quote: MediaQuote;
  condition: ShopCondition;
  giftAid: boolean;
  donorReference: string;
  donorOptIn: boolean;
}): MediaRailDraft {
  const creator = input.record.creator.trim()
    || (input.record.format === 'book' ? 'Unknown author' : input.record.format === 'unknown' ? '' : 'Unknown artist');
  return {
    category: input.record.category,
    brand: creator,
    style: input.record.title,
    condition: input.condition,
    sizeLabel: input.record.code,
    suggestedPriceGbp: input.quote.railGbp,
    lowGbp: input.quote.railGbp,
    highGbp: input.quote.premiumGbp,
    sendOnline: input.quote.sendOnline,
    giftAid: input.giftAid,
    donorReference: input.donorReference.trim(),
    donorOptIn: input.donorOptIn,
    onlineValueGbp: input.quote.onlineValueGbp,
    onlineOrigin: input.quote.onlineOrigin,
    onlineReason: input.quote.onlineReason,
    onlineValueSource: input.quote.onlineValueSource,
    identificationSource: 'barcode',
    imageUrl: input.record.coverUrl,
    barcode: input.record.code,
    mediaFormat: input.record.formatLabel,
    priceSource: 'shop_band',
  };
}
