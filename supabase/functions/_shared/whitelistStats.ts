/**
 * Robust price stats for item_whitelist aggregates.
 * Percentiles use linear interpolation on the sorted sample (same as numpy default).
 * Trimmed mean drops 10% from each tail when the sample is large enough.
 */

export type PriceStats = {
  count: number;
  median: number;
  p25: number;
  p75: number;
  trimmed: number;
};

const MIN_PRICE = 0.5;
const MAX_PRICE = 5000;

export function isValidWhitelistPrice(n: number): boolean {
  return Number.isFinite(n) && n > MIN_PRICE && n <= MAX_PRICE;
}

export function roundGbp(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Linear-interpolated percentile. `p` is 0–1. Empty input returns NaN. */
export function percentile(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) return NaN;
  if (sortedAsc.length === 1) return sortedAsc[0] ?? NaN;
  const clamped = Math.min(1, Math.max(0, p));
  const idx = (sortedAsc.length - 1) * clamped;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedAsc[lo] ?? NaN;
  const low = sortedAsc[lo] ?? NaN;
  const high = sortedAsc[hi] ?? NaN;
  return low * (hi - idx) + high * (idx - lo);
}

export function medianOfSorted(sortedAsc: number[]): number {
  return percentile(sortedAsc, 0.5);
}

/**
 * Mean after dropping `trimRatio` from each tail.
 * Falls back to the plain mean when the sample is too small to trim.
 */
export function trimmedMean(sortedAsc: number[], trimRatio = 0.1): number {
  if (sortedAsc.length === 0) return NaN;
  const drop = Math.floor(sortedAsc.length * trimRatio);
  const start = drop;
  const end = sortedAsc.length - drop;
  const slice = end > start ? sortedAsc.slice(start, end) : sortedAsc;
  const sum = slice.reduce((a, b) => a + b, 0);
  return sum / slice.length;
}

/** Filter invalid prices, then compute count / median / p25 / p75 / trimmed mean. */
export function computePriceStats(rawPrices: number[]): PriceStats | null {
  const prices = rawPrices.filter(isValidWhitelistPrice).sort((a, b) => a - b);
  if (prices.length === 0) return null;
  return {
    count: prices.length,
    median: roundGbp(medianOfSorted(prices)),
    p25: roundGbp(percentile(prices, 0.25)),
    p75: roundGbp(percentile(prices, 0.75)),
    trimmed: roundGbp(trimmedMean(prices)),
  };
}
