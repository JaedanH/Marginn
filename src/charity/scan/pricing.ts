/**
 * Rail price for a sale in about 14 days, from an online figure times a shop ratio.
 * The online figure is either eBay Browse active asking prices or the seed table.
 * The seed table is not sold-listing data.
 */

import { isPremiumBrand, type ShopCategory, type ShopCondition } from '../pricingGuide';

export type PriceOrigin = 'ebay-active' | 'seed' | 'unavailable';

/** Typical online asking prices in GBP for a good-condition item. SEED, not sold comps. */
export const SEED_ONLINE_GOOD_GBP: Record<ShopCategory, { value: number; highstreet: number; premium: number }> = {
  tshirt: { value: 8, highstreet: 14, premium: 35 },
  shirt: { value: 10, highstreet: 18, premium: 40 },
  jeans: { value: 15, highstreet: 28, premium: 55 },
  trousers: { value: 12, highstreet: 24, premium: 50 },
  dress: { value: 14, highstreet: 30, premium: 60 },
  skirt: { value: 10, highstreet: 18, premium: 40 },
  jacket: { value: 20, highstreet: 40, premium: 90 },
  coat: { value: 25, highstreet: 45, premium: 120 },
  knitwear: { value: 12, highstreet: 25, premium: 55 },
  hoodie: { value: 14, highstreet: 28, premium: 60 },
  trainers: { value: 20, highstreet: 40, premium: 90 },
  shoes: { value: 16, highstreet: 35, premium: 80 },
  bag: { value: 12, highstreet: 25, premium: 70 },
  book: { value: 8, highstreet: 14, premium: 28 },
  vinyl: { value: 22, highstreet: 30, premium: 45 },
  cd: { value: 5, highstreet: 8, premium: 12 },
  dvd: { value: 6, highstreet: 9, premium: 14 },
  game: { value: 14, highstreet: 22, premium: 36 },
  other: { value: 10, highstreet: 18, premium: 40 },
};

const CONDITION_FACTOR: Record<ShopCondition, number> = {
  good: 1,
  fair: 0.75,
  worn: 0.5,
};

export const DEFAULT_RAIL_RATIO = 0.4;
/** High-value / send-online threshold. A confirmed premium brand also flags the item. */
export const DEFAULT_SEND_ONLINE_GBP = 25;

export interface PriceQuote {
  onlineValueGbp: number | null;
  onlineOrigin: PriceOrigin;
  railGbp: number | null;
  recommendedGbp: number | null;
  premiumGbp: number | null;
  sendOnline: boolean;
  thresholdGbp: number;
  railRatio: number;
  label: string;
  /** Low and high of the eBay asking sample, after outlier trimming. Null on the seed table. */
  askingLowGbp: number | null;
  askingHighGbp: number | null;
}

export function seedOnlineGbp(category: ShopCategory, condition: ShopCondition, brand: string): number {
  const row = SEED_ONLINE_GOOD_GBP[category];
  const tier = isPremiumBrand(brand) ? row.premium : brand.trim() ? row.highstreet : row.value;
  return Math.max(2, Math.round(tier * CONDITION_FACTOR[condition]));
}

export function quotePrice(input: {
  category: ShopCategory | '';
  condition: ShopCondition | '';
  brand: string;
  /** When false, the brand string is ignored and the unbranded category seed is used. */
  brandConfirmed?: boolean;
  /** Median of eBay Browse active asking prices, when the key is set and results came back. */
  ebayActiveMedianGbp: number | null;
  ebayLowGbp?: number | null;
  ebayHighGbp?: number | null;
  /** True when the eBay figures are already the 15% asking-to-sold estimate. */
  ebayEstimatedSold?: boolean;
  ebayCount: number;
  railRatio?: number;
  sendOnlineThresholdGbp?: number;
}): PriceQuote {
  const ratio = clampRatio(input.railRatio ?? DEFAULT_RAIL_RATIO);
  const threshold = input.sendOnlineThresholdGbp ?? DEFAULT_SEND_ONLINE_GBP;
  if (!input.category || !input.condition) {
    return {
      onlineValueGbp: null,
      onlineOrigin: 'unavailable',
      railGbp: null,
      recommendedGbp: null,
      premiumGbp: null,
      sendOnline: false,
      thresholdGbp: threshold,
      railRatio: ratio,
      askingLowGbp: null,
      askingHighGbp: null,
      label: 'Confirm category and condition. No price has been guessed from the photo alone.',
    };
  }

  const brandConfirmed = input.brandConfirmed !== false && input.brand.trim().length > 0;
  const pricedBrand = brandConfirmed ? input.brand : '';
  const ebay = input.ebayActiveMedianGbp != null && input.ebayCount >= 3 ? input.ebayActiveMedianGbp : null;
  const online = ebay ?? seedOnlineGbp(input.category, input.condition, pricedBrand);
  const origin: PriceOrigin = ebay != null ? 'ebay-active' : 'seed';
  const rail = Math.max(1, Math.round(online * ratio));
  const recommended = Math.max(rail, Math.round(online * Math.min(0.9, ratio + 0.15)));
  const premium = Math.max(recommended, Math.round(online * Math.min(0.95, ratio + 0.3)));
  const premiumSignal = brandConfirmed && isPremiumBrand(pricedBrand);
  const vinylSignal = input.category === 'vinyl';
  const aboveThreshold = online >= threshold;
  const sendOnline = aboveThreshold || premiumSignal || vinylSignal;
  const flagReason = vinylSignal && !aboveThreshold && !premiumSignal
    ? 'Flagged because vinyl is treated as a high-value format.'
    : premiumSignal && !aboveThreshold
      ? 'Flagged because the brand is on the premium list and was confirmed from the label.'
      : aboveThreshold
        ? `Flagged because the estimate is at least £${threshold}.`
        : '';
  const brandLine = brandConfirmed
    ? 'The brand was read as its own word on the label, so the brand tier is used.'
    : 'Generic category price. The brand was not confirmed, so the unbranded seed for this category is used.';
  const askingLowGbp = origin === 'ebay-active' && typeof input.ebayLowGbp === 'number' ? input.ebayLowGbp : null;
  const askingHighGbp = origin === 'ebay-active' && typeof input.ebayHighGbp === 'number' ? input.ebayHighGbp : null;
  const range = askingLowGbp != null && askingHighGbp != null ? `, middle half £${askingLowGbp}–£${askingHighGbp}` : '';
  const sourceLine = origin !== 'ebay-active'
    ? 'This online figure is the seed table, not a sold listing.'
    : input.ebayEstimatedSold
      ? `Estimated sold price${range}. About 15% below live eBay UK pre-owned asking prices. Not eBay sold history.`
      : `Online figure is the median of ${input.ebayCount} eBay active asking prices (Browse API)${range}. These are asking prices, not an estimated sold price.`;
  const choice = sendOnline ? 'The shop chooses whether to list it.' : '';
  const label = [brandLine, sourceLine, flagReason, `Rail price is ${Math.round(ratio * 100)}% of the online figure, aimed at about 14 days.`, choice]
    .filter(Boolean)
    .join(' ');

  return {
    onlineValueGbp: online,
    onlineOrigin: origin,
    railGbp: rail,
    recommendedGbp: recommended,
    premiumGbp: premium,
    sendOnline,
    thresholdGbp: threshold,
    railRatio: ratio,
    askingLowGbp,
    askingHighGbp,
    label,
  };
}

export function clampRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_RAIL_RATIO;
  return Math.min(0.85, Math.max(0.15, ratio));
}

export type OutcomeKind = 'sold_fast' | 'sold' | 'reduced' | 'unsold';

/**
 * Nudge the shop's rail ratio from outcomes.
 * Fast sales mean the rail was low, so the ratio inches up. Unsold or reduced stock inches it down.
 * This is a rule, not a trained model.
 */
export function suggestRailRatio(current: number, outcomes: OutcomeKind[]): number {
  let ratio = clampRatio(current);
  if (outcomes.length === 0) return ratio;
  for (const outcome of outcomes) {
    if (outcome === 'sold_fast') ratio += 0.02;
    else if (outcome === 'sold') ratio += 0.005;
    else if (outcome === 'reduced') ratio -= 0.02;
    else ratio -= 0.03;
  }
  return clampRatio(Math.round(ratio * 100) / 100);
}
