/** Price bands from official eBay Browse listings and Marginn item_whitelist rows. */

export const MIN_EBAY_COMPS_FOR_DISPLAY = 10;
export const PLATFORM_FEE_RATE = 0.12;
export const SHIPPING_GBP = 4;
export const MARGIN_BUFFER_GBP = 10;

export const CONDITION_MULTIPLIER: Record<string, number> = {
  LIKE_NEW: 1.0,
  GOOD: 0.85,
  LIGHT_WEAR: 0.72,
  FADED: 0.55,
  CRACKED_LOGO: 0.45,
  STAINS: 0.35,
  HEAVY_WEAR: 0.3,
};

export function median(values: number[]): number {
  const nums = values.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (nums.length === 0) return 0;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 !== 0 ? nums[mid]! : Math.round((nums[mid - 1]! + nums[mid]!) / 2);
}

export function filterOutlierPrices(prices: number[]): number[] {
  const valid = prices.filter((p) => Number.isFinite(p) && p > 0.5 && p < 5000);
  if (valid.length <= 2) return valid;
  const sorted = [...valid].sort((a, b) => a - b);
  const mid = median(sorted);
  const kept = sorted.filter((p) => p >= mid * 0.25 && p <= mid * 2.5);
  return kept.length > 0 ? kept : sorted;
}

export interface WhitelistRow {
  brand?: string | null;
  item_type?: string | null;
  listing_title?: string | null;
  price?: number | string | null;
  platform?: string | null;
  image_url?: string | null;
  listing_url?: string | null;
}

export function whitelistPriceBand(
  rows: readonly WhitelistRow[],
  itemType: string,
): { median: number; count: number; prices: number[] } {
  const type = itemType.trim().toLowerCase();
  const prices: number[] = [];
  for (const row of rows) {
    const price = Number(row.price);
    if (!Number.isFinite(price) || price <= 0) continue;
    const rowType = String(row.item_type ?? "").toLowerCase();
    const title = String(row.listing_title ?? "").toLowerCase();
    if (type && type !== "unknown" && rowType && rowType !== "unknown") {
      if (!rowType.includes(type) && !type.includes(rowType) && !title.includes(type)) continue;
    }
    prices.push(price);
  }
  const cleaned = filterOutlierPrices(prices);
  return { median: median(cleaned), count: cleaned.length, prices: cleaned };
}

const BRAND_TITLE_ALIASES: Record<string, string[]> = {
  "ralph lauren": ["ralph lauren", "polo ralph"],
  "levi's": ["levi's", "levis", "levi"],
  "le creuset": ["le creuset", "creuset"],
};

export function listingMatchesBrand(title: string, brand: string): boolean {
  const hay = title.toLowerCase();
  const key = brand.trim().toLowerCase();
  if (!key || key === "unknown") return true;
  const aliases = BRAND_TITLE_ALIASES[key] ?? [key];
  return aliases.some((alias) => hay.includes(alias));
}

export function relevantBrowsePrices(
  listings: Array<{ title: string; price: number }>,
  brand: string,
  itemType: string,
): number[] {
  const typeNoun = itemType.trim().toLowerCase().split(/\s+/).pop() ?? "";
  const matched = listings.filter((listing) => {
    if (!listingMatchesBrand(listing.title, brand)) return false;
    if (!typeNoun || typeNoun.length < 3) return true;
    return listing.title.toLowerCase().includes(typeNoun) || listingMatchesBrand(listing.title, brand);
  });
  const pool = matched.length >= 3 ? matched : listings.filter((listing) => listingMatchesBrand(listing.title, brand));
  return filterOutlierPrices((pool.length > 0 ? pool : listings).map((listing) => listing.price));
}

export function resolveFastResale(input: {
  browsePrices: number[];
  browseTotal: number;
  whitelistMedian: number;
  whitelistCount: number;
  brandBaseline: number;
  conditionGrade: string;
}): { resaleGbp: number; usedLiveEbay: boolean; compCount: number; source: string } {
  const browse = filterOutlierPrices(input.browsePrices);
  const browseMedian = median(browse);
  const compCount = Math.max(browse.length, input.browseTotal, 0);
  if (browseMedian > 0 && compCount >= MIN_EBAY_COMPS_FOR_DISPLAY) {
    return { resaleGbp: Math.max(1, Math.round(browseMedian)), usedLiveEbay: true, compCount, source: "browse_api" };
  }
  if (input.whitelistMedian > 0 && input.whitelistCount >= 5) {
    const blended = browseMedian > 0
      ? Math.round((browseMedian + input.whitelistMedian) / 2)
      : Math.round(input.whitelistMedian);
    return {
      resaleGbp: Math.max(1, blended),
      usedLiveEbay: false,
      compCount: Math.max(compCount, input.whitelistCount),
      source: "item_whitelist",
    };
  }
  if (browseMedian > 0) {
    return { resaleGbp: Math.max(1, Math.round(browseMedian)), usedLiveEbay: true, compCount, source: "browse_api" };
  }
  const mult = CONDITION_MULTIPLIER[input.conditionGrade] ?? 0.7;
  const fallback = Math.max(15, Math.round((input.brandBaseline || 40) * mult));
  return { resaleGbp: fallback, usedLiveEbay: false, compCount, source: "brand_baseline" };
}

export function buildMargin(resaleGbp: number, buyPrice: number) {
  const resale = Math.max(1, Math.round(resaleGbp));
  const platformFee = Math.round(resale * PLATFORM_FEE_RATE);
  const maxBuy = Math.max(0, Math.round(resale - platformFee - SHIPPING_GBP - MARGIN_BUFFER_GBP));
  const net = buyPrice > 0 ? Math.round(resale - buyPrice - platformFee - SHIPPING_GBP) : null;
  const roi = buyPrice > 0 ? Math.round(((resale - buyPrice) / buyPrice) * 100) : null;
  return {
    resale_gbp: resale,
    platform_fee_rate: PLATFORM_FEE_RATE,
    platform_fee_gbp: platformFee,
    shipping_gbp: SHIPPING_GBP,
    margin_buffer_gbp: MARGIN_BUFFER_GBP,
    buy_price_gbp: buyPrice > 0 ? buyPrice : null,
    net_profit_gbp: net,
    max_buy_price_gbp: maxBuy,
    roi_percent: roi,
  };
}

export function listingDecision(insufficient: boolean, netProfit: number | null): "BUY" | "MAYBE" | "SKIP" {
  if (insufficient || netProfit === null) return "MAYBE";
  if (netProfit > 10) return "BUY";
  if (netProfit > 0) return "MAYBE";
  return "SKIP";
}
