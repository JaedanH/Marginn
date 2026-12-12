/**
 * In-shop quick-sale bands for UK charity rails.
 *
 * These are a published pricing policy (whole pounds), not sold prices from
 * Vinted, Depop, or eBay. Shops can treat them as a starting point and
 * override the category or condition before saving.
 *
 * Online value is never taken from this file.
 */

export type ShopCategory =
  | 'tshirt'
  | 'shirt'
  | 'jeans'
  | 'trousers'
  | 'dress'
  | 'skirt'
  | 'jacket'
  | 'coat'
  | 'knitwear'
  | 'hoodie'
  | 'trainers'
  | 'shoes'
  | 'bag'
  | 'book'
  | 'vinyl'
  | 'cd'
  | 'dvd'
  | 'game'
  | 'other';

export type ShopCondition = 'good' | 'fair' | 'worn';

export interface PriceBand {
  price: number;
  low: number;
  high: number;
}

export const PRICE_GUIDE_LABEL =
  'Rail price aimed at a sale within about two weeks. Kept separate from any online estimate. This is the shop price guide, not a live sold price.';

/** Gift Aid adds 25p for each £1 of an eligible donation. Not part of the rail price. */
export function giftAidClaimGbp(railPriceGbp: number | null): number | null {
  if (railPriceGbp == null || !Number.isFinite(railPriceGbp) || railPriceGbp <= 0) return null;
  return Math.round(railPriceGbp * 25) / 100;
}

export function formatGbpPence(amount: number): string {
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/** Flag for online sale when a live sold estimate reaches this many pounds. */
export const ONLINE_SET_ASIDE_GBP = 25;

export const CATEGORY_LABELS: Record<ShopCategory, string> = {
  tshirt: 'T-shirt',
  shirt: 'Shirt or blouse',
  jeans: 'Jeans',
  trousers: 'Trousers',
  dress: 'Dress',
  skirt: 'Skirt',
  jacket: 'Jacket',
  coat: 'Coat',
  knitwear: 'Knitwear',
  hoodie: 'Hoodie',
  trainers: 'Trainers',
  shoes: 'Shoes',
  bag: 'Bag',
  book: 'Book',
  vinyl: 'Vinyl',
  cd: 'CD',
  dvd: 'DVD',
  game: 'Video game',
  other: 'Other',
};

export const CONDITION_LABELS: Record<ShopCondition, string> = {
  good: 'Good',
  fair: 'Fair',
  worn: 'Worn',
};

export const SHOP_CATEGORIES = Object.keys(CATEGORY_LABELS) as ShopCategory[];
export const SHOP_CONDITIONS = Object.keys(CONDITION_LABELS) as ShopCondition[];

const BANDS: Record<ShopCategory, Record<ShopCondition, PriceBand>> = {
  tshirt: {
    good: { price: 4, low: 3, high: 5 },
    fair: { price: 3, low: 2, high: 4 },
    worn: { price: 2, low: 1, high: 3 },
  },
  shirt: {
    good: { price: 5, low: 4, high: 6 },
    fair: { price: 4, low: 3, high: 5 },
    worn: { price: 2, low: 2, high: 3 },
  },
  jeans: {
    good: { price: 8, low: 6, high: 10 },
    fair: { price: 6, low: 5, high: 8 },
    worn: { price: 4, low: 3, high: 5 },
  },
  trousers: {
    good: { price: 6, low: 5, high: 8 },
    fair: { price: 5, low: 4, high: 6 },
    worn: { price: 3, low: 2, high: 4 },
  },
  dress: {
    good: { price: 8, low: 6, high: 12 },
    fair: { price: 6, low: 5, high: 8 },
    worn: { price: 4, low: 3, high: 5 },
  },
  skirt: {
    good: { price: 5, low: 4, high: 7 },
    fair: { price: 4, low: 3, high: 5 },
    worn: { price: 2, low: 2, high: 3 },
  },
  jacket: {
    good: { price: 12, low: 10, high: 16 },
    fair: { price: 8, low: 6, high: 12 },
    worn: { price: 5, low: 4, high: 7 },
  },
  coat: {
    good: { price: 15, low: 12, high: 20 },
    fair: { price: 10, low: 8, high: 14 },
    worn: { price: 6, low: 5, high: 8 },
  },
  knitwear: {
    good: { price: 6, low: 5, high: 8 },
    fair: { price: 4, low: 3, high: 6 },
    worn: { price: 3, low: 2, high: 4 },
  },
  hoodie: {
    good: { price: 6, low: 5, high: 8 },
    fair: { price: 5, low: 4, high: 6 },
    worn: { price: 3, low: 2, high: 4 },
  },
  trainers: {
    good: { price: 10, low: 8, high: 14 },
    fair: { price: 7, low: 5, high: 10 },
    worn: { price: 4, low: 3, high: 6 },
  },
  shoes: {
    good: { price: 8, low: 6, high: 12 },
    fair: { price: 6, low: 4, high: 8 },
    worn: { price: 3, low: 2, high: 5 },
  },
  bag: {
    good: { price: 6, low: 4, high: 10 },
    fair: { price: 4, low: 3, high: 6 },
    worn: { price: 2, low: 2, high: 4 },
  },
  book: {
    good: { price: 3, low: 2, high: 4 },
    fair: { price: 2, low: 1, high: 3 },
    worn: { price: 1, low: 1, high: 2 },
  },
  vinyl: {
    good: { price: 6, low: 4, high: 8 },
    fair: { price: 4, low: 3, high: 6 },
    worn: { price: 2, low: 1, high: 3 },
  },
  cd: {
    good: { price: 2, low: 1, high: 3 },
    fair: { price: 1, low: 1, high: 2 },
    worn: { price: 1, low: 1, high: 1 },
  },
  dvd: {
    good: { price: 2, low: 1, high: 3 },
    fair: { price: 1, low: 1, high: 2 },
    worn: { price: 1, low: 1, high: 1 },
  },
  game: {
    good: { price: 5, low: 3, high: 7 },
    fair: { price: 3, low: 2, high: 5 },
    worn: { price: 2, low: 1, high: 3 },
  },
  other: {
    good: { price: 4, low: 3, high: 6 },
    fair: { price: 3, low: 2, high: 4 },
    worn: { price: 2, low: 1, high: 3 },
  },
};

/**
 * Brands that charity rails often underprice. Matching is a set-aside hint
 * only. It never invents an online price.
 */
const PREMIUM_BRANDS = [
  'stone island',
  'barbour',
  'canada goose',
  'moncler',
  'burberry',
  'ralph lauren',
  'the north face',
  'north face',
  'patagonia',
  'arcteryx',
  'arc teryx',
  'belstaff',
  'dr martens',
  'dr marten',
  'mulberry',
  'cp company',
  'c p company',
  'maison margiela',
  'acne studios',
  'vivienne westwood',
  'allsaints',
  'all saints',
];

export function shopBand(category: ShopCategory, condition: ShopCondition): PriceBand {
  return BANDS[category][condition];
}

export function formatGbp(amount: number): string {
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
    maximumFractionDigits: 0,
  }).format(amount);
}

function normaliseBrand(brand: string): string {
  return brand
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isPremiumBrand(brand: string): boolean {
  const n = normaliseBrand(brand);
  if (!n || n === 'unknown' || n === 'unknown brand' || n.includes('brand unclear')) return false;
  return PREMIUM_BRANDS.some((entry) => {
    const p = normaliseBrand(entry);
    return n === p || n.includes(p);
  });
}

const ITEM_TYPE_RULES: Array<[RegExp, ShopCategory]> = [
  [/vinyl|\blp\b/i, 'vinyl'],
  [/\b(cd|compact disc)\b/i, 'cd'],
  [/dvd|blu-ray|\bvhs\b/i, 'dvd'],
  [/video game|playstation|\bxbox\b|nintendo/i, 'game'],
  [/\b(book|novel|hardback|paperback|isbn)\b/i, 'book'],
  [/trainer|sneaker|runner/i, 'trainers'],
  [/shoe|boot|loafer|heel|sandal/i, 'shoes'],
  [/hoodie|sweatshirt/i, 'hoodie'],
  [/jumper|sweater|knit|cardigan/i, 'knitwear'],
  [/coat|parka|overcoat/i, 'coat'],
  [/jacket|blazer|gilet|fleece/i, 'jacket'],
  [/jean|denim/i, 'jeans'],
  [/trouser|chino|jogger|legging/i, 'trousers'],
  [/dress|jumpsuit/i, 'dress'],
  [/skirt/i, 'skirt'],
  [/t-?shirt|tee\b|vest\b/i, 'tshirt'],
  [/shirt|blouse/i, 'shirt'],
  [/bag|handbag|backpack|tote/i, 'bag'],
];

export function categoryFromItemType(itemType: string, categoryHint: string): ShopCategory | null {
  const blob = `${itemType} ${categoryHint}`.trim();
  if (!blob) return null;
  for (const [pattern, category] of ITEM_TYPE_RULES) {
    if (pattern.test(blob)) return category;
  }
  return 'other';
}

export function conditionFromGrade(grade: string): ShopCondition | null {
  const g = grade.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (g === 'LIKE_NEW' || g === 'GOOD') return 'good';
  if (g === 'LIGHT_WEAR' || g === 'FADED') return 'fair';
  if (g === 'CRACKED_LOGO' || g === 'STAINS' || g === 'HEAVY_WEAR') return 'worn';
  if (g === 'FAIR') return 'fair';
  if (g === 'WORN') return 'worn';
  return null;
}
