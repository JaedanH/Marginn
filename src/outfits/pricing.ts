/** Bundle price is the shop's figure. It cannot sit above the sum of the parts. */

export function roundGbp(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100) / 100;
}

export function sumOfParts(prices: readonly number[]): number {
  return roundGbp(prices.reduce((total, price) => total + (Number.isFinite(price) ? price : 0), 0));
}

export interface BundlePricing {
  sumOfPartsGbp: number;
  bundlePriceGbp: number;
  discountGbp: number;
  discountPercent: number;
}

export function bundlePricing(prices: readonly number[], bundlePriceGbp: number): BundlePricing {
  const sum = sumOfParts(prices);
  if (sum <= 0) throw new Error('Add priced pieces before setting a bundle price.');
  if (!Number.isFinite(bundlePriceGbp) || bundlePriceGbp <= 0) {
    throw new Error('Bundle price must be more than £0.');
  }
  const price = roundGbp(bundlePriceGbp);
  if (price > sum) throw new Error('Bundle price cannot be above the sum of parts.');
  const discountGbp = roundGbp(sum - price);
  const discountPercent = sum === 0 ? 0 : Math.round((discountGbp / sum) * 1000) / 10;
  return { sumOfPartsGbp: sum, bundlePriceGbp: price, discountGbp, discountPercent };
}

export function outfitTotal(prices: readonly number[]): number {
  return sumOfParts(prices);
}
