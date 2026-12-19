/**
 * Brands and item types processed by build-whitelist.
 * Order is stable for cursor offsets. Add a brand or item type here only —
 * the builder, Marginn sold matcher, and tests all read this list.
 */

export const WHITELIST_BRANDS = [
  "Nike",
  "Adidas",
  "Reebok",
  "Ralph Lauren",
  "Tommy Hilfiger",
  "Levi's",
  "Wrangler",
  "Lee",
  "Fred Perry",
  "Lacoste",
  "Fila",
  "Ellesse",
  "Kappa",
  "Umbro",
  "Sergio Tacchini",
  "Stone Island",
  "CP Company",
  "Burberry",
  "Paul Smith",
  "Ted Baker",
  "Hugo Boss",
  "Barbour",
  "Supreme",
  "Palace",
  "Stussy",
  "Carhartt",
  "Gucci",
  "Prada",
  "Louis Vuitton",
  "Balenciaga",
] as const;

export type WhitelistBrand = (typeof WHITELIST_BRANDS)[number];

/** Garment types searched on eBay and used when grouping Marginn sold rows. */
export const WHITELIST_ITEM_TYPES = [
  { type: "trainers", keywords: "trainers" },
  { type: "boots", keywords: "boots" },
  { type: "jeans", keywords: "jeans" },
  { type: "trousers", keywords: "trousers" },
  { type: "shorts", keywords: "shorts" },
  { type: "jacket", keywords: "jacket" },
  { type: "hoodie", keywords: "hoodie" },
  { type: "t-shirt", keywords: "t-shirt" },
  { type: "shirt", keywords: "shirt" },
  { type: "jumper", keywords: "jumper" },
  { type: "dress", keywords: "dress" },
  { type: "skirt", keywords: "skirt" },
  { type: "bag", keywords: "bag" },
  { type: "hat", keywords: "hat" },
  { type: "accessory", keywords: "accessory" },
] as const;

export type WhitelistItemType = (typeof WHITELIST_ITEM_TYPES)[number]["type"];

export function ebayBrandKeywords(brand: string): string {
  return brand.trim();
}

export function ebayBrandItemKeywords(brand: string, itemKeywords: string): string {
  return `${brand.trim()} ${itemKeywords.trim()}`.trim();
}

/** Longest brand first so "Ralph Lauren" wins over a shorter overlapping token. */
export function matchWhitelistBrand(text: string): WhitelistBrand | null {
  const hay = text.trim().toLowerCase();
  if (!hay) return null;
  const ranked = [...WHITELIST_BRANDS].sort((a, b) => b.length - a.length);
  for (const brand of ranked) {
    if (hay === brand.toLowerCase() || hay.includes(brand.toLowerCase())) {
      return brand;
    }
  }
  return null;
}
