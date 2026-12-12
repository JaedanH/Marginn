/**
 * Charity-shop asking-price sample from eBay Browse item summaries.
 * Pre-owned adult clothing by default. BNWT and kids' listings are left out
 * unless the query itself asks for them. The median uses at most 50 kept listings.
 */

export const CHARITY_SAMPLE_TARGET = 50;
export const CHARITY_PAGE_LIMIT = 50;
export const CHARITY_MAX_PAGES = 2;
export const CHARITY_PAGE_TIMEOUT_MS = 7000;
export const CHARITY_FETCH_BUDGET_MS = 9000;

const MIN_PRICE_GBP = 0.5;
const MAX_PRICE_GBP = 2000;

export interface BrowseListing {
  title: string;
  price: number;
  condition: string | null;
}

export interface BrowsePage {
  total: number | null;
  items: BrowseListing[];
  /** Item summaries returned by this page, before GBP parsing. */
  seen?: number;
}

export interface AskingPriceSummary {
  medianGbp: number | null;
  lowGbp: number | null;
  highGbp: number | null;
  count: number;
  outliersRemoved: number;
  prices: number[];
}

const KIDS_WORD =
  /\b(?:kids?|kiddies|children(?:['’]s)?|child|baby|babies|toddler|toddlers|infant|infants|newborn|newborns|youth|teens?|junior|juniors|boys?|girls?)\b/i;

const BUNDLE =
  /\b(?:bundles?|job\s*lots?|joblots?|lots?\s+of|packs?\s+of|\d+\s*-?\s*packs?|x\s*[2-9]|tracksuits?|pyjamas?|pajamas?|(?:two|2|three|3)[\s-]*(?:pc|piece)s?|multipacks?|multi[-\s]?packs?|matching\s+sets?)\b/i;

const DAMAGED =
  /\b(?:faulty|spares?|repairs?|damaged|damage|ripped|stained|stains|for\s+parts|as[\s-]is|not\s+working)\b|(?<!button\s)\bholes?\b/i;

const ACCESSORY =
  /\b(?:wax\s+dressing|thornproof\s+dressing|hood\s+only|liner\s+only|belt\s+only|laces|insoles?|polish|care\s+kits?)\b/i;

const KIDS_AGE =
  /\b(?:age|aged)\s*\d{1,2}\b|\b\d{1,2}\s*(?:-|–|to)\s*\d{1,2}\s*(?:months?|mths?|years?|yrs?|y)\b|\b\d{1,2}\s*(?:months?|mths?)\b|\b\d{1,2}\s*(?:years?|yrs)\b|\b\d{1,2}y\b|\b(?:0-3|3-6|6-9|9-12|12-18|18-24)\s*m(?:onths?)?\b/i;

const CLOTHING =
  /\b(?:t-?shirts?|tshirts?|tees?|shirts?|blouses?|tops?|polos?|jumpers?|knits?|knitwear|cardigans?|sweaters?|sweatshirts?|hoodies?|fleeces?|gilets?|jackets?|coats?|overcoats?|blazers?|dress(?:es)?|skirts?|jeans?|trousers?|pants|shorts|joggers?|leggings|trainers?|sneakers?|shoes?|boots?|bags?|trench(?:es)?|parkas?|anoraks?|wax)\b/i;

const BRAND_NEW_PHRASE =
  /\b(?:bnwt|bnib|bnwob|nwot|nwt)\b|\bbrand[\s-]*new\b|\bnew\s+with\s+tags?\b|\b(?:still\s+tagged|tags?\s+attached)\b|\b(?:unworn|never\s+worn|never\s+been\s+worn|unused)\b/i;

const LIKE_NEW = /\b(?:like[\s-]*new|as[\s-]*new|nearly[\s-]*new|almost[\s-]*new|good\s+as\s+new)\b/i;

const BRAND_PREFIX = /\bnew\s+(?:look|balance|era|york)\b/gi;

export function queryAsksForKids(query: string): boolean {
  return KIDS_WORD.test(query) || KIDS_AGE.test(query);
}

export function queryIsAdultClothing(query: string): boolean {
  return CLOTHING.test(query);
}

export function isKidsListing(title: string): boolean {
  return KIDS_WORD.test(title) || KIDS_AGE.test(title);
}

export function titleSaysBrandNew(title: string): boolean {
  if (BRAND_NEW_PHRASE.test(title)) return true;
  if (LIKE_NEW.test(title)) return false;
  const withoutBrands = title.replace(BRAND_PREFIX, " ");
  return /\bnew\b/i.test(withoutBrands);
}

export function queryAsksForNew(query: string): boolean {
  return titleSaysBrandNew(query);
}

export function isBrandNewListing(title: string, condition?: string | null): boolean {
  const conditionText = (condition ?? "").trim().toLowerCase();
  if (
    conditionText &&
    !/\b(?:pre-?owned|used|open box|refurbished|like[\s-]*new)\b/.test(conditionText) &&
    /\bnew\b/.test(conditionText)
  ) {
    return true;
  }
  return titleSaysBrandNew(title);
}

export function isBundleListing(title: string): boolean {
  return BUNDLE.test(title);
}

export function queryAsksForBundle(query: string): boolean {
  return BUNDLE.test(query);
}

export function isDamagedListing(title: string, condition?: string | null): boolean {
  return DAMAGED.test(`${title} ${condition ?? ""}`);
}

export function queryAsksForDamaged(query: string): boolean {
  return DAMAGED.test(query);
}

export function isAccessoryListing(title: string): boolean {
  return ACCESSORY.test(title);
}

export function queryAsksForAccessory(query: string): boolean {
  return ACCESSORY.test(query);
}

export function listingFitsCharityQuery(listing: BrowseListing, query: string): boolean {
  if (!listing.title || !(listing.price > 0)) return false;
  if (!queryAsksForDamaged(query) && isDamagedListing(listing.title, listing.condition)) return false;
  if (!queryAsksForBundle(query) && isBundleListing(listing.title)) return false;
  const wantsNew = queryAsksForNew(query);
  const brandNew = isBrandNewListing(listing.title, listing.condition);
  if (wantsNew !== brandNew) return false;
  if (!queryAsksForKids(query) && queryIsAdultClothing(query) && isKidsListing(listing.title)) return false;
  if (queryIsAdultClothing(query) && !queryAsksForAccessory(query) && isAccessoryListing(listing.title)) return false;
  return true;
}

/**
 * Browse `conditions` accepts only NEW, USED, and UNSPECIFIED.
 * Finer names such as USED_GOOD are ignored, and eBay then returns new stock too.
 * https://developer.ebay.com/api-docs/buy/static/ref-buy-browse-filters.html
 */
export function browseFilter(query: string): string {
  const conditions = queryAsksForNew(query) ? "conditions:{NEW}" : "conditions:{USED}";
  return `priceCurrency:GBP,buyingOptions:{FIXED_PRICE},${conditions}`;
}

export function browseSearchParams(query: string, offset: number, limit: number): URLSearchParams {
  return new URLSearchParams({
    q: query,
    limit: String(limit),
    offset: String(offset),
    filter: browseFilter(query),
  });
}

export function parseBrowseListing(raw: unknown): BrowseListing | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const title = typeof item.title === "string" ? item.title.trim() : "";
  const priceObj = item.price;
  if (!title || !priceObj || typeof priceObj !== "object") return null;
  const priceRec = priceObj as Record<string, unknown>;
  const currency = typeof priceRec.currency === "string" ? priceRec.currency.toUpperCase() : "";
  if (currency && currency !== "GBP") return null;
  const rawPrice = priceRec.value;
  const price = typeof rawPrice === "number" ? rawPrice : typeof rawPrice === "string" ? Number(rawPrice) : NaN;
  if (!Number.isFinite(price) || price < MIN_PRICE_GBP || price > MAX_PRICE_GBP) return null;
  const condition = typeof item.condition === "string" && item.condition.trim() ? item.condition.trim() : null;
  return { title, price, condition };
}

export function selectCharityListings(
  listings: BrowseListing[],
  query: string,
  target = CHARITY_SAMPLE_TARGET,
): BrowseListing[] {
  const kept: BrowseListing[] = [];
  for (const listing of listings) {
    if (!listingFitsCharityQuery(listing, query)) continue;
    kept.push(listing);
    if (kept.length >= target) break;
  }
  return kept;
}

export async function collectCharitySample(
  query: string,
  fetchPage: (args: { offset: number; limit: number }) => Promise<BrowsePage>,
  options?: { target?: number; pageLimit?: number; maxPages?: number },
): Promise<{ listings: BrowseListing[]; scanned: number; pages: number }> {
  const target = options?.target ?? CHARITY_SAMPLE_TARGET;
  const pageLimit = options?.pageLimit ?? CHARITY_PAGE_LIMIT;
  const maxPages = options?.maxPages ?? CHARITY_MAX_PAGES;
  const kept: BrowseListing[] = [];
  let scanned = 0;
  let pages = 0;
  let offset = 0;
  let total: number | null = null;
  while (pages < maxPages && kept.length < target) {
    const page = await fetchPage({ offset, limit: pageLimit });
    pages += 1;
    const items = page.items ?? [];
    const seen = page.seen ?? items.length;
    if (typeof page.total === "number") total = page.total;
    scanned += seen;
    if (seen === 0) break;
    for (const item of items) {
      if (!listingFitsCharityQuery(item, query)) continue;
      kept.push(item);
      if (kept.length >= target) break;
    }
    offset += seen;
    if (seen < pageLimit) break;
    if (total != null && offset >= total) break;
  }
  return { listings: kept.slice(0, target), scanned, pages };
}

function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo] ?? NaN;
  const low = sorted[lo] ?? NaN;
  const high = sorted[hi] ?? NaN;
  return low * (hi - idx) + high * (idx - lo);
}

function medianOf(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? NaN;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function trimOutliers(sorted: number[]): { kept: number[]; removed: number } {
  if (sorted.length < 4) return { kept: sorted, removed: 0 };
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;
  let kept: number[];
  if (!(iqr > 0)) {
    const mid = medianOf(sorted);
    kept = sorted.filter((price) => price >= mid * 0.4 && price <= mid * 2.5);
  } else {
    const low = q1 - 1.5 * iqr;
    const high = q3 + 1.5 * iqr;
    kept = sorted.filter((price) => price >= low && price <= high);
  }
  if (kept.length < Math.min(4, sorted.length)) return { kept: sorted, removed: 0 };
  return { kept, removed: sorted.length - kept.length };
}

/** Active asking prices sit above completed sales. 15% is the charity-floor adjustment. */
export const ASKING_TO_SOLD_RATE = 0.85;

/** Whole pounds, at least £1, for a positive asking price. */
export function estimatedSoldGbp(askingGbp: number): number {
  if (!Number.isFinite(askingGbp) || askingGbp <= 0) return 0;
  return Math.max(1, Math.round(askingGbp * ASKING_TO_SOLD_RATE));
}

export function summariseAskingPrices(prices: number[]): AskingPriceSummary {
  const valid = prices
    .filter((price) => Number.isFinite(price) && price >= MIN_PRICE_GBP && price <= MAX_PRICE_GBP)
    .sort((a, b) => a - b);
  if (valid.length === 0) {
    return { medianGbp: null, lowGbp: null, highGbp: null, count: 0, outliersRemoved: 0, prices: [] };
  }
  const trimmed = trimOutliers(valid);
  const used = trimmed.kept;
  // Volunteers see the middle half of the cleaned sample, not the outer min and max.
  const low = quantile(used, 0.25);
  const high = quantile(used, 0.75);
  return {
    medianGbp: Math.round(medianOf(used)),
    lowGbp: Math.round(low),
    highGbp: Math.round(high),
    count: used.length,
    outliersRemoved: trimmed.removed,
    prices: used,
  };
}

function sentence(line: string): string {
  const trimmed = line.trim();
  if (!trimmed) return "";
  const head = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return head.endsWith(".") ? head : `${head}.`;
}

export function charityPriceNote(input: {
  mode: "sandbox" | "production";
  query: string;
  summary: AskingPriceSummary;
  scanned: number;
}): string {
  const wantsNew = queryAsksForNew(input.query);
  const clothing = queryIsAdultClothing(input.query);
  const wantsKids = queryAsksForKids(input.query);
  const condition = wantsNew ? "brand-new " : "pre-owned ";
  const audience = !clothing ? "" : wantsKids ? "kids' " : "adult ";
  const summary = input.summary;
  const sold = soldFigures(summary, !wantsNew);
  const core = summary.medianGbp == null || summary.count === 0
    ? `No ${condition}${audience}eBay active asking prices matched on EBAY_GB.`
    : sold.applied
      ? `Estimated sold price £${sold.median} from ${summary.count} ${condition}${audience}eBay listings, middle half £${sold.low}–£${sold.high}. About 15% below live eBay UK pre-owned asking prices (asking median £${summary.medianGbp}, middle half £${summary.lowGbp}–£${summary.highGbp}). Not eBay sold history.`
      : `Median of ${summary.count} ${condition}${audience}eBay active asking prices on EBAY_GB, middle half £${summary.lowGbp}–£${summary.highGbp}. These are asking prices, not an estimated sold price.`;
  const checked = input.scanned > 0
    ? ` Checked ${input.scanned} active listings (up to ${CHARITY_SAMPLE_TARGET} kept).`
    : "";
  const filters: string[] = [];
  if (!wantsNew) filters.push("brand-new (BNWT) listings were left out");
  if (clothing && !wantsKids) filters.push("kids', baby, teen, and youth listings were left out");
  if (clothing && !queryAsksForBundle(input.query) && !queryAsksForDamaged(input.query)) {
    filters.push("bundles, damaged items, and spare accessories were left out");
  }
  if (summary.outliersRemoved > 0) {
    const n = summary.outliersRemoved;
    filters.push(
      `${n} ${n === 1 ? "price" : "prices"} outside the central range ${n === 1 ? "was" : "were"} left out`,
    );
  }
  const filterText = filters.map(sentence).join(" ");
  const sandbox = input.mode === "sandbox"
    ? " Live Browse stays off unless EBAY_ENV=production and EBAY_ALLOW_PRODUCTION=true."
    : "";
  const closing = sold.applied ? "" : " Not sold prices.";
  return `${core}${checked}${filterText ? ` ${filterText}` : ""}${closing}${sandbox}`;
}

function soldFigures(summary: AskingPriceSummary, preOwned: boolean): {
  applied: boolean;
  median: number | null;
  low: number | null;
  high: number | null;
} {
  if (!preOwned || summary.medianGbp == null) {
    return { applied: false, median: summary.medianGbp, low: summary.lowGbp, high: summary.highGbp };
  }
  let low = summary.lowGbp == null ? null : estimatedSoldGbp(summary.lowGbp);
  let high = summary.highGbp == null ? null : estimatedSoldGbp(summary.highGbp);
  if (low != null && high != null && low > high) high = low;
  return { applied: true, median: estimatedSoldGbp(summary.medianGbp), low, high };
}

export function quoteCharityBrowse(input: {
  mode: "sandbox" | "production";
  query: string;
  listings: BrowseListing[];
  scanned: number;
}): {
  median_gbp: number | null;
  low_gbp: number | null;
  high_gbp: number | null;
  active_asking_median_gbp: number | null;
  active_asking_low_gbp: number | null;
  active_asking_high_gbp: number | null;
  estimated_sold: boolean;
  asking_to_sold_rate: number | null;
  count: number;
  scanned: number;
  outliers_removed: number;
  note: string;
} {
  const summary = summariseAskingPrices(input.listings.map((listing) => listing.price));
  const sold = soldFigures(summary, !queryAsksForNew(input.query));
  return {
    median_gbp: sold.median,
    low_gbp: sold.low,
    high_gbp: sold.high,
    active_asking_median_gbp: summary.medianGbp,
    active_asking_low_gbp: summary.lowGbp,
    active_asking_high_gbp: summary.highGbp,
    estimated_sold: sold.applied,
    asking_to_sold_rate: sold.applied ? ASKING_TO_SOLD_RATE : null,
    count: summary.count,
    scanned: input.scanned,
    outliers_removed: summary.outliersRemoved,
    note: charityPriceNote({
      mode: input.mode,
      query: input.query,
      summary,
      scanned: input.scanned,
    }),
  };
}
