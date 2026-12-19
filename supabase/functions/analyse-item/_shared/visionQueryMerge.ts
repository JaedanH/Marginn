/**
 * Google Vision search-query merge.
 * Vision may add specific labels. It must not replace a stronger query,
 * drop a detected brand, or accept generic / marketplace words.
 */

export const GOOGLE_VISION_QUERY_MIN_CONFIDENCE = 0.7;

const SIZE_WORDS = new Set([
  "xs", "s", "m", "l", "xl", "xxl", "xxxl", "xxs", "small", "medium", "large", "size",
]);
const COLOUR_WORDS = new Set([
  "black", "white", "red", "blue", "navy", "green", "grey", "gray", "pink", "yellow",
  "orange", "brown", "beige", "cream", "ivory", "charcoal", "olive", "burgundy", "maroon",
]);
const CONDITION_WORDS = new Set([
  "excellent", "good", "fair", "poor", "vintage", "used", "pre", "owned", "new", "bnwt", "nwt",
]);
const GENERIC_WORDS = new Set([
  "mens", "men", "womens", "women", "clothing", "apparel", "fashion", "unisex", "spring",
  "summer", "fall", "winter", "autumn", "wear", "collection", "official", "authentic",
  "clothes", "hoodie", "shirt", "jacket",
]);

/** Marketplace, watermark, garment-part, and material-only labels Vision often returns. */
export const VISION_QUERY_STOPLIST = new Set([
  "pocket", "pockets", "sleeve", "sleeves", "textile", "textiles", "fabric", "cloth",
  "earthenware", "porcelain", "ceramic", "stoneware", "pottery", "woolen", "woollen",
  "coat", "bag", "tote", "item", "product", "photo", "image", "picture", "screenshot",
  "watermark", "logo", "label", "tag", "brand", "style", "look",
  "vinted", "ebay", "depop", "facebook", "instagram", "gumtree", "shpock",
  "sold", "listing", "marketplace",
  "clothing", "apparel", "fashion", "wear", "outfit",
]);

const MATERIAL_WORDS = new Set([
  "wool", "wax", "waxed", "leather", "cotton", "denim", "cashmere", "suede", "linen",
  "silk", "nylon", "polyester", "corduroy", "tweed", "fleece", "canvas",
  "down", "quilted", "shearling", "merino",
]);

const ITEM_TYPE_WORDS = new Set([
  "jacket", "coat", "jeans", "jean", "hoodie", "shirt", "dress", "skirt", "trousers",
  "jumper", "knit", "knitwear", "boot", "boots", "trainer", "trainers", "shoe", "shoes",
  "bag", "tote", "casserole", "dutch", "oven", "mug", "plate", "bowl", "teapot",
  "sneaker", "sneakers", "loafer", "loafers", "parka", "gilet", "waistcoat", "blazer",
  "cardigan", "sweatshirt", "tshirt", "tee", "shorts", "leggings", "scarf", "hat",
]);

export interface VisionQueryMergeInput {
  originalQuery: string;
  detectedBrand: string;
  visionLabel: string;
  visionConfidence?: number;
  /** Higher-confidence logo evidence only. Web labels are not logo evidence. */
  visionLogoBrand?: string;
  visionLogoConfidence?: number;
  detectedBrandConfidence?: number;
}

function normalizeQuery(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function tokenize(value: string): string[] {
  return normalizeQuery(value)
    .split(/[\s,/|]+/)
    .map((tok) => tok.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, ""))
    .filter(Boolean);
}

function tokenKey(value: string): string {
  return value.toLowerCase().replace(/['’]/g, "");
}

function queryContainsBrand(query: string, brand: string): boolean {
  const needle = normalizeQuery(brand).toLowerCase();
  if (!needle) return false;
  return normalizeQuery(query).toLowerCase().includes(needle);
}

function isModelToken(token: string): boolean {
  const t = tokenKey(token);
  if (/^\d{3,4}$/.test(t)) return true;
  if (/^(?:air|force|max|jordan|stan|smith|chuck|taylor|old|skool|superstar|gazelle|samba)$/i.test(t)) {
    return true;
  }
  return /[a-z]/i.test(t) && /\d/.test(t) && t.length >= 2;
}

function isMaterialToken(token: string): boolean {
  return MATERIAL_WORDS.has(tokenKey(token));
}

function isItemTypeToken(token: string): boolean {
  return ITEM_TYPE_WORDS.has(tokenKey(token));
}

function isStopToken(token: string): boolean {
  const t = tokenKey(token);
  if (!t) return true;
  if (VISION_QUERY_STOPLIST.has(t)) return true;
  if (GENERIC_WORDS.has(t) || SIZE_WORDS.has(t) || CONDITION_WORDS.has(t)) return true;
  if (t.length < 2) return true;
  return false;
}

/** Specific Vision tokens: brand, model, or material kept with an item type. */
export function specificVisionTokens(label: string, detectedBrand = ""): string[] {
  const raw = tokenize(label);
  if (raw.length === 0) return [];
  if (raw.length === 1) return [];

  const brandKeys = new Set(tokenize(detectedBrand).map(tokenKey));
  const kept: string[] = [];
  for (const tok of raw) {
    const key = tokenKey(tok);
    if (brandKeys.has(key)) {
      kept.push(tok);
      continue;
    }
    if (isStopToken(tok) && !isMaterialToken(tok) && !isItemTypeToken(tok) && !isModelToken(tok)) {
      continue;
    }
    kept.push(tok);
  }

  const specific = kept.filter((tok) => {
    const key = tokenKey(tok);
    if (brandKeys.has(key)) return true;
    if (isModelToken(tok) || isMaterialToken(tok) || isItemTypeToken(tok)) return true;
    if (COLOUR_WORDS.has(key)) return true;
    return !isStopToken(tok);
  });

  const hasBrand = specific.some((tok) => brandKeys.has(tokenKey(tok))) ||
    (detectedBrand !== "" && queryContainsBrand(label, detectedBrand));
  const hasModel = specific.some(isModelToken);
  const hasMaterial = specific.some(isMaterialToken);
  const hasItem = specific.some(isItemTypeToken);
  const distinctive = specific.filter((tok) => {
    const key = tokenKey(tok);
    return !COLOUR_WORDS.has(key) && !isStopToken(tok);
  });

  if (hasModel) return specific;
  if (hasMaterial && hasItem) return specific;
  if (hasBrand && (hasModel || hasItem || hasMaterial || distinctive.length >= 2)) return specific;
  if (distinctive.length >= 2 && (hasItem || hasMaterial || hasBrand)) return specific;
  return [];
}

export function isRejectedVisionLabel(label: string, detectedBrand = ""): boolean {
  const raw = tokenize(label);
  if (raw.length === 0) return true;
  if (raw.length === 1) return true;
  const keys = raw.map(tokenKey);
  if (keys.every((k) => VISION_QUERY_STOPLIST.has(k) || GENERIC_WORDS.has(k) || isStopToken(k))) {
    return true;
  }
  if (keys.some((k) => k === "vinted" || k === "ebay" || k === "depop")) return true;
  return specificVisionTokens(label, detectedBrand).length === 0;
}

function informativeTokens(query: string): string[] {
  return tokenize(query).filter((tok) =>
    !isStopToken(tok) || isMaterialToken(tok) || isItemTypeToken(tok) || isModelToken(tok)
  );
}

/** Higher is a stronger marketplace query. Brand, model, and item type weigh most. */
export function searchQueryStrength(query: string, detectedBrand = ""): number {
  const text = normalizeQuery(query);
  if (!text) return 0;
  const tokens = tokenize(text);
  if (tokens.length === 1 && (isStopToken(tokens[0]!) || VISION_QUERY_STOPLIST.has(tokenKey(tokens[0]!)))) {
    return 0;
  }

  let score = 0;
  const info = informativeTokens(text);
  score += info.length;
  if (detectedBrand && queryContainsBrand(text, detectedBrand)) score += 5;
  if (tokens.some(isModelToken)) score += 3;
  if (tokens.some(isItemTypeToken)) score += 2;
  if (tokens.some(isMaterialToken)) score += 1;
  if (tokens.length === 1) score -= 2;
  return score;
}

function brandsConflict(detectedBrand: string, visionLabel: string): boolean {
  const detected = normalizeQuery(detectedBrand);
  if (!detected) return false;
  if (queryContainsBrand(visionLabel, detected)) return false;
  const visionTokens = tokenize(visionLabel);
  if (visionTokens.length === 0) return false;
  const first = visionTokens[0]!;
  if (isModelToken(first) || isMaterialToken(first) || isItemTypeToken(first) || COLOUR_WORDS.has(tokenKey(first))) {
    return false;
  }
  if (isStopToken(first)) return false;
  return tokenKey(first) !== tokenKey(tokenize(detected)[0] ?? "");
}

function canOverrideDetectedBrand(input: VisionQueryMergeInput): boolean {
  const logo = normalizeQuery(input.visionLogoBrand ?? "");
  if (!logo) return false;
  const logoConf = input.visionLogoConfidence ?? 0;
  const detectedConf = input.detectedBrandConfidence ?? 0;
  if (logoConf < GOOGLE_VISION_QUERY_MIN_CONFIDENCE) return false;
  if (logoConf <= detectedConf) return false;
  const detected = normalizeQuery(input.detectedBrand);
  if (!detected) return true;
  return tokenKey(logo) !== tokenKey(detected);
}

/**
 * Keep the original model/category query and detected brand.
 * Vision may only add specific labels, and never replace a stronger query with a weaker one.
 */
export function mergeVisionSearchQuery(input: VisionQueryMergeInput): {
  searchQuery: string;
  refined: boolean;
} {
  const original = normalizeQuery(input.originalQuery);
  const detectedBrand = normalizeQuery(input.detectedBrand);
  const visionLabel = normalizeQuery(input.visionLabel);
  const fallback = original || detectedBrand || "clothing";

  const logoOverride = canOverrideDetectedBrand(input);
  const brandToKeep = logoOverride ? normalizeQuery(input.visionLogoBrand ?? "") : detectedBrand;

  let kept = original;
  if (brandToKeep && kept && !queryContainsBrand(kept, brandToKeep) && queryContainsBrand(original, detectedBrand)) {
    kept = `${brandToKeep} ${kept}`.trim();
  } else if (brandToKeep && !kept) {
    kept = brandToKeep;
  } else if (
    detectedBrand &&
    original &&
    queryContainsBrand(original, detectedBrand) &&
    !queryContainsBrand(kept, detectedBrand)
  ) {
    kept = `${detectedBrand} ${original}`.trim();
  }

  if (!visionLabel || isRejectedVisionLabel(visionLabel, brandToKeep || detectedBrand)) {
    return { searchQuery: kept || fallback, refined: false };
  }

  if (!logoOverride && brandsConflict(detectedBrand, visionLabel)) {
    return { searchQuery: kept || fallback, refined: false };
  }

  const additions = specificVisionTokens(visionLabel, brandToKeep || detectedBrand).filter((tok) => {
    const key = tokenKey(tok);
    if (kept && tokenize(kept).some((existing) => tokenKey(existing) === key)) return false;
    if (
      !logoOverride &&
      detectedBrand &&
      brandsConflict(detectedBrand, tok) &&
      !isModelToken(tok) &&
      !isMaterialToken(tok) &&
      !isItemTypeToken(tok)
    ) {
      return false;
    }
    return true;
  });

  if (additions.length === 0) {
    return { searchQuery: kept || fallback, refined: false };
  }

  const mergedParts: string[] = [];
  const seen = new Set<string>();
  for (const part of [...tokenize(brandToKeep), ...tokenize(kept), ...additions]) {
    const key = tokenKey(part);
    if (!part || seen.has(key)) continue;
    seen.add(key);
    mergedParts.push(part);
  }
  const merged = mergedParts.join(" ").trim();

  const originalStrength = searchQueryStrength(kept || fallback, brandToKeep || detectedBrand);
  const mergedStrength = searchQueryStrength(merged, brandToKeep || detectedBrand);
  if (mergedStrength < originalStrength) {
    return { searchQuery: kept || fallback, refined: false };
  }
  if (brandToKeep && kept && queryContainsBrand(kept, brandToKeep) && !queryContainsBrand(merged, brandToKeep)) {
    return { searchQuery: kept, refined: false };
  }
  if (
    detectedBrand &&
    original &&
    queryContainsBrand(original, detectedBrand) &&
    !logoOverride &&
    !queryContainsBrand(merged, detectedBrand)
  ) {
    return { searchQuery: original, refined: false };
  }

  const originalModels = tokenize(original).filter(isModelToken).map(tokenKey);
  if (originalModels.some((model) => !tokenize(merged).some((tok) => tokenKey(tok) === model))) {
    return { searchQuery: kept || fallback, refined: false };
  }

  const refined = merged.toLowerCase() !== (kept || fallback).toLowerCase();
  return { searchQuery: merged || fallback, refined };
}
