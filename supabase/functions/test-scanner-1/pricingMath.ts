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

/** Same two-pass average trim as classic `filterOutliers`. */
export function filterOutlierPrices(prices: number[]): number[] {
  const floored = prices.filter((p) => Number.isFinite(p) && p >= 2 && p < 5000);
  if (floored.length <= 1) return floored;
  const rawAvg = floored.reduce((a, b) => a + b, 0) / floored.length;
  const firstPass = floored.filter((p) => p >= rawAvg * 0.2 && p <= rawAvg * 3);
  if (firstPass.length === 0) return floored;
  const cleanAvg = firstPass.reduce((a, b) => a + b, 0) / firstPass.length;
  const secondPass = firstPass.filter((p) => p >= cleanAvg * 0.25 && p <= cleanAvg * 2.5);
  return secondPass.length > 0 ? secondPass : firstPass;
}

export interface WhitelistRow {
  brand?: string | null;
  item_type?: string | null;
  listing_title?: string | null;
  price?: number | string | null;
  platform?: string | null;
  image_url?: string | null;
  listing_url?: string | null;
  date_sold?: string | null;
  condition?: string | null;
}

export function whitelistPriceBand(
  rows: readonly WhitelistRow[],
  itemType: string,
): { median: number; count: number; prices: number[] } {
  const type = itemType.trim().toLowerCase();
  const prices: number[] = [];
  const sold: number[] = [];
  for (const row of rows) {
    const price = Number(row.price);
    if (!Number.isFinite(price) || price <= 0) continue;
    const rowType = String(row.item_type ?? "").toLowerCase();
    const title = String(row.listing_title ?? "").toLowerCase();
    if (type && type !== "unknown" && rowType && rowType !== "unknown") {
      if (!rowType.includes(type) && !type.includes(rowType) && !title.includes(type)) continue;
    }
    prices.push(price);
    if (row.date_sold) sold.push(price);
  }
  const cleaned = filterOutlierPrices(sold.length >= 5 ? sold : prices);
  return { median: median(cleaned), count: cleaned.length, prices: cleaned };
}

const BRAND_TITLE_ALIASES: Record<string, string[]> = {
  "ralph lauren": ["ralph lauren", "polo ralph"],
  "levi's": ["levi's", "levis", "levi"],
  "le creuset": ["le creuset", "creuset"],
  primark: ["primark"],
};

const TYPE_ALIASES: Record<string, string[]> = {
  jacket: ["jacket", "coat", "blazer", "parka"],
  blazer: ["blazer", "jacket"],
  coat: ["coat", "jacket"],
  dress: ["dress"],
  "blazer dress": ["blazer dress", "dress"],
  casserole: ["casserole", "dutch oven", "cocotte"],
  "casserole dish": ["casserole", "dutch oven", "cocotte"],
  "polo shirt": ["polo shirt", "polo"],
  shirt: ["shirt"],
  top: ["top", "polo"],
};

const ACCESSORY_OR_LOT =
  /\b(job\s*lot|bundle|wholesale|spare|spares|replacement|parts?\s+only|lid\s+only|knob|handle\s+only|for\s+parts)\b/i;

const CONDITION_TERMS: Record<string, string[]> = {
  LIKE_NEW: ["like new", "bnwt", "brand new", "new with tags", "unworn", "mint"],
  GOOD: ["good", "excellent", "vgc", "very good"],
  LIGHT_WEAR: ["light wear", "lightly worn"],
  FADED: ["faded", "fade"],
  CRACKED_LOGO: ["cracked logo", "peeling logo"],
  STAINS: ["stain", "stained"],
  HEAVY_WEAR: ["heavy wear", "well worn", "damaged", "hole", "rip", "fault"],
};

function brandTokensMatch(title: string, brand: string): boolean {
  return listingMatchesBrand(title, brand);
}

function typeMatches(title: string, itemType: string): boolean {
  const type = itemType.trim().toLowerCase();
  if (!type || type === "unknown") return true;
  const hay = title.toLowerCase();
  if (ACCESSORY_OR_LOT.test(hay)) return false;
  if (type === "polo shirt" || type === "polo") return /\bpolo\b/.test(hay);
  if (type === "blazer dress") return hay.includes("blazer") || hay.includes("dress");
  if (type.includes("casserole")) {
    if (/\blid\b/.test(hay) && !/\b(casserole|cocotte|dish|dutch)\b/.test(hay)) return false;
    return /\b(casserole|cocotte|dutch oven|dish)\b/.test(hay);
  }
  if (hay.includes(type)) return true;
  const aliases = TYPE_ALIASES[type] ?? [];
  return aliases.some((alias) => hay.includes(alias));
}

function conditionFits(title: string, condition: string | undefined, grade: string): boolean {
  const hay = `${title} ${condition ?? ""}`.toLowerCase();
  const heavy = CONDITION_TERMS.HEAVY_WEAR ?? [];
  if ((grade === "LIKE_NEW" || grade === "GOOD") && heavy.some((term) => hay.includes(term))) {
    return false;
  }
  return true;
}

export function listingRelevance(
  title: string,
  brand: string,
  itemType: string,
  conditionGrade: string,
  listingCondition?: string,
): number {
  let score = 0;
  if (!brand || brand.toLowerCase() === "unknown") score += 0.4;
  else if (brandTokensMatch(title, brand)) score += 0.45;
  if (typeMatches(title, itemType)) score += 0.35;
  if (conditionFits(title, listingCondition, conditionGrade)) score += 0.2;
  return score;
}

export function listingMatchesBrand(title: string, brand: string): boolean {
  const hay = title.toLowerCase();
  const key = brand.trim().toLowerCase();
  if (!key || key === "unknown") return true;
  const aliases = BRAND_TITLE_ALIASES[key] ?? [key];
  return aliases.some((alias) => hay.includes(alias));
}

/**
 * Classic comparable gate: brand, item type, and condition, then outlier trim.
 * Browse API rows are active asking prices. Sold whitelist rows are preferred earlier.
 */
export function relevantBrowsePrices(
  listings: Array<{ title: string; price: number; condition?: string }>,
  brand: string,
  itemType: string,
  conditionGrade = "GOOD",
): number[] {
  const trustedBrand = brand.trim() && brand.trim().toLowerCase() !== "unknown";
  const usable = listings.filter((listing) => !ACCESSORY_OR_LOT.test(listing.title));
  const relevant = usable.filter((listing) => {
    if (trustedBrand && !listingMatchesBrand(listing.title, brand)) return false;
    if (!typeMatches(listing.title, itemType)) return false;
    return conditionFits(listing.title, listing.condition, conditionGrade);
  });
  const scored = usable.filter((listing) =>
    listingRelevance(listing.title, brand, itemType, conditionGrade, listing.condition) >= 0.55
    && typeMatches(listing.title, itemType)
  );
  const pool = scored.length >= 3
    ? scored
    : relevant.length >= 2
    ? relevant
    : trustedBrand
    ? usable.filter((listing) =>
      listingMatchesBrand(listing.title, brand)
      && typeMatches(listing.title, itemType)
      && conditionFits(listing.title, listing.condition, conditionGrade)
    )
    : usable;
  return filterOutlierPrices(pool.map((listing) => listing.price));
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
  // Count the listings that survived relevance and outlier trim. eBay's raw total is not a sold-comp count.
  const compCount = browse.length;
  if (browseMedian > 0 && (compCount >= 3 || input.browseTotal >= MIN_EBAY_COMPS_FOR_DISPLAY)) {
    return { resaleGbp: Math.max(1, Math.round(browseMedian)), usedLiveEbay: true, compCount: Math.max(compCount, input.browseTotal), source: "browse_api_active" };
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
    return { resaleGbp: Math.max(1, Math.round(browseMedian)), usedLiveEbay: true, compCount, source: "browse_api_active" };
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
