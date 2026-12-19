/**
 * Search-query rules for the fast scanner.
 * A marketplace query keeps the brand and the item type. Single generic words
 * such as "Pocket", "Coat", or "porcelain" are rejected (see PR #17).
 */

export const WEAK_QUERY_WORDS = new Set([
  "pocket",
  "coat",
  "porcelain",
  "earthenware",
  "woolen",
  "woollen",
  "textile",
  "sleeve",
  "vinted",
  "ebay",
  "depop",
  "clothing",
  "apparel",
  "fashion",
  "product",
  "item",
  "unknown",
]);

const CONDITION_GRADES = new Set([
  "LIKE_NEW",
  "GOOD",
  "LIGHT_WEAR",
  "FADED",
  "CRACKED_LOGO",
  "STAINS",
  "HEAVY_WEAR",
]);

export function normaliseCondition(raw: unknown): string {
  const grade = String(raw ?? "GOOD").trim().toUpperCase().replace(/\s+/g, "_");
  return CONDITION_GRADES.has(grade) ? grade : "GOOD";
}

export function queryTokens(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9'+\s-]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/** True when the query is empty, one token, or only weak marketplace words. */
export function isWeakSearchQuery(query: string): boolean {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return true;
  if (tokens.length === 1) return true;
  return tokens.every((t) => WEAK_QUERY_WORDS.has(t));
}

export function queryContainsBrand(query: string, brand: string): boolean {
  const b = brand.trim().toLowerCase();
  if (!b || b === "unknown") return false;
  return query.toLowerCase().includes(b);
}

function pushUnique(parts: string[], value: string) {
  const cleaned = value.trim();
  if (!cleaned) return;
  const key = cleaned.toLowerCase();
  if (parts.some((p) => p.toLowerCase() === key)) return;
  parts.push(cleaned);
}

/**
 * Build a priced search string. Brand stays first when trusted.
 * Colour and item type fill in so the query is never a single generic word.
 */
export function buildFastSearchQuery(input: {
  brand: string;
  brandTrusted: boolean;
  productLine: string;
  itemType: string;
  colour: string;
  material: string;
  modelQuery?: string;
}): string {
  const parts: string[] = [];
  if (input.brandTrusted) pushUnique(parts, input.brand);
  pushUnique(parts, input.productLine);
  pushUnique(parts, input.material);
  pushUnique(parts, input.colour);
  pushUnique(parts, input.itemType);

  let query = parts.join(" ").trim();
  const model = (input.modelQuery ?? "").trim();
  if (model && !isWeakSearchQuery(model)) {
    const modelKeepsBrand = !input.brandTrusted || queryContainsBrand(model, input.brand);
    if (modelKeepsBrand && queryTokens(model).length >= queryTokens(query).length) {
      query = model;
    }
  }

  if (input.brandTrusted && !queryContainsBrand(query, input.brand)) {
    query = `${input.brand} ${query}`.trim();
  }
  if (isWeakSearchQuery(query)) {
    const fallback = [input.brandTrusted ? input.brand : "", input.itemType || "clothing item"]
      .filter(Boolean)
      .join(" ")
      .trim();
    query = fallback || "clothing item";
  }
  return query;
}

export function needsSecondPass(input: {
  brand: string;
  brandConfidence: number;
  searchQuery: string;
  ocrBrand: string;
}): boolean {
  const brand = input.brand.trim();
  const unknown = !brand || brand.toLowerCase() === "unknown";
  if (unknown || input.brandConfidence < 0.7) return true;
  if (isWeakSearchQuery(input.searchQuery)) return true;
  if (input.ocrBrand && brand.toLowerCase() !== input.ocrBrand.trim().toLowerCase()) return true;
  return false;
}
