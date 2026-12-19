/**
 * Search-query rules for Test Scanner 1.
 * A detected brand always leads the query. Model numbers and the item-type noun stay.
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
  "unbranded",
  "none",
]);

const PLACEHOLDER_QUERY_WORDS = new Set([
  "unknown",
  "unbranded",
  "none",
  "unknownbrand",
  "nobrand",
]);

/** Strip placeholder brand words from any query string. */
export function stripPlaceholderQuery(query: string): string {
  return query
    .split(/\s+/)
    .filter((word) => {
      const key = word.toLowerCase().replace(/[^a-z0-9]+/g, "");
      return key && !PLACEHOLDER_QUERY_WORDS.has(key);
    })
    .join(" ")
    .trim();
}

const CONNECTORS = new Set(["and", "with", "of", "for", "the", "a", "an", "in", "on"]);
const GENERIC_MATERIALS = new Set([
  "wool",
  "cotton",
  "polyester",
  "blend",
  "mixed",
  "fabric",
  "material",
  "likely",
  "knit",
  "knitted",
]);
const DISTINCTIVE_MATERIALS = new Set([
  "leather",
  "suede",
  "cashmere",
  "silk",
  "linen",
  "denim",
  "wax",
  "waxed",
  "shearling",
  "tweed",
  "corduroy",
  "gore-tex",
  "goretex",
  "cast",
  "iron",
  "stoneware",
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

/** Live scans_item_type_bucket_check allows only HIGH, MED, LOW. Same mapping as classic. */
export function normaliseItemBucket(raw: unknown): "HIGH" | "MED" | "LOW" {
  const bucket = String(raw ?? "MED").trim().toUpperCase();
  if (bucket === "HIGH" || bucket === "MED" || bucket === "LOW") return bucket;
  return "MED";
}

const HIGH_BUCKET_TYPES = new Set(["jacket", "coat", "casserole dish", "trainers", "boots", "bag"]);
const LOW_BUCKET_BRANDS = new Set(["primark", "george", "asda", "pepco", "matalan"]);

/**
 * Haiku returns MED for every item when the prompt only lists the three words.
 * Keep a model HIGH or LOW. Treat MED, missing, and invalid as unset and classify
 * from the brand and item type. Unbranded items are LOW. Barbour is HIGH.
 */
export function computeItemBucket(input: {
  brand: string;
  itemType: string;
  brandTier?: string | null;
  modelBucket?: unknown;
}): "HIGH" | "MED" | "LOW" {
  const brand = input.brand.trim().toLowerCase();
  const tier = String(input.brandTier ?? "").trim().toUpperCase();
  const type = input.itemType.trim().toLowerCase();
  const unbranded = !brand || brand === "unknown" || brand === "unbranded";
  if (unbranded && /\b(coat|jacket|puffer|overcoat|outerwear|leather bag|handbag)\b/.test(type)) return "MED";
  if (unbranded || LOW_BUCKET_BRANDS.has(brand) || tier === "D") return "LOW";
  const raw = String(input.modelBucket ?? "").trim().toUpperCase();
  if (raw === "HIGH" || raw === "LOW") return raw;
  if (tier === "A" || tier === "B" || HIGH_BUCKET_TYPES.has(type) || brand === "barbour") return "HIGH";
  return "MED";
}

const SPECIFIC_TYPES = [
  "polo shirt",
  "blazer dress",
  "casserole dish",
  "t-shirt",
];

const TYPE_PRIORITY = [
  "casserole dish",
  "casserole",
  "polo shirt",
  "blazer dress",
  "jacket",
  "blazer",
  "coat",
  "dress",
  "jeans",
  "hoodie",
  "jumper",
  "trainers",
  "boots",
  "shirt",
  "skirt",
  "trousers",
  "top",
  "bag",
  "mug",
  "plate",
  "bottle",
  "drill",
];

/** Keep one resale item type. Specific names such as polo shirt and blazer dress stay. */
export function primaryItemType(raw: string): string {
  const text = raw.trim().toLowerCase();
  if (!text) return "";
  for (const specific of SPECIFIC_TYPES) {
    if (!(text === specific || text.includes(specific))) continue;
    if (specific === "blazer dress" && /\b(jacket|coat)\b/.test(text)) continue;
    return specific;
  }
  const hits = TYPE_PRIORITY.filter((type) => new RegExp(`\\b${type}\\b`).test(text));
  if (hits.length <= 1) return raw.trim();
  if (hits.includes("jacket")) return "jacket";
  if (hits.includes("blazer")) return "blazer";
  if (hits.includes("casserole")) return "casserole dish";
  return raw.trim();
}

/** Stanley and similar flasks are bottles even if the model says drill. */
export function correctItemType(itemType: string, brand: string, evidence: string): string {
  const type = primaryItemType(itemType);
  const hay = `${brand} ${evidence} ${itemType}`.toLowerCase();
  if (/\b(stanley|flask|tumbler|bottle)\b/.test(hay) && (type === "drill" || type === "item" || !type)) {
    return "bottle";
  }
  return type;
}

const OTHER_TYPE_WORDS = new Set(TYPE_PRIORITY.flatMap((type) => type.split(/[\s-]+/)));

/** Drop extra garment nouns so the query keeps one item type. */
export function keepOneItemType(query: string, itemType: string): string {
  const keep = new Set(itemType.trim().toLowerCase().split(/\s+/).filter(Boolean));
  return query
    .split(/\s+/)
    .filter((word) => {
      const key = word.toLowerCase();
      if (!OTHER_TYPE_WORDS.has(key)) return true;
      return keep.has(key);
    })
    .join(" ")
    .trim();
}

export function queryTokens(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9'+\s-]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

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

function detectedBrand(brand: string): string {
  const trimmed = brand.trim();
  const key = trimmed.toLowerCase();
  if (!trimmed || key === "unknown" || key === "unbranded" || key === "none" || key === "n/a") return "";
  return trimmed;
}

function pushUnique(parts: string[], value: string) {
  const cleaned = value.trim();
  if (!cleaned) return;
  const key = cleaned.toLowerCase();
  if (parts.some((p) => p.toLowerCase() === key)) return;
  parts.push(cleaned);
}

function materialTokens(material: string): string[] {
  const tokens = queryTokens(material.replace(/\([^)]*\)/g, " "));
  const distinctive = tokens.filter((token) => DISTINCTIVE_MATERIALS.has(token));
  if (distinctive.length > 0) return distinctive;
  return [];
}

/** Drop guesses, Unknown, generic materials, repeats, and a trailing connector. */
export function cleanSearchQuery(query: string, brand = "", itemType = "", productLine = ""): string {
  const withoutParens = query.replace(/\([^)]*\)/g, " ");
  const raw = withoutParens
    .replace(/[^a-zA-Z0-9'+\s-]/g, " ")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const token of raw) {
    const key = token.toLowerCase();
    if (PLACEHOLDER_QUERY_WORDS.has(key) || key === "likely") continue;
    if (GENERIC_MATERIALS.has(key)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    tokens.push(token);
  }

  const ordered: string[] = [];
  for (const token of detectedBrand(brand).split(/\s+/).filter(Boolean)) {
    if (ordered.some((part) => part.toLowerCase() === token.toLowerCase())) continue;
    ordered.push(token);
  }
  for (const token of productLine.trim().split(/\s+/).filter(Boolean)) {
    if (ordered.some((part) => part.toLowerCase() === token.toLowerCase())) continue;
    ordered.push(token);
  }
  for (const token of tokens) {
    if (ordered.some((part) => part.toLowerCase() === token.toLowerCase())) continue;
    ordered.push(token);
  }
  for (const token of itemType.trim().split(/\s+/).filter(Boolean)) {
    const key = token.toLowerCase();
    if (!key || key === "unknown" || CONNECTORS.has(key)) continue;
    if (ordered.some((part) => part.toLowerCase() === key)) continue;
    ordered.push(token);
  }

  while (ordered.length > 0 && CONNECTORS.has(ordered[ordered.length - 1]!.toLowerCase())) {
    ordered.pop();
  }
  const clipped = ordered.slice(0, 8);
  while (clipped.length > 0 && CONNECTORS.has(clipped[clipped.length - 1]!.toLowerCase())) {
    clipped.pop();
  }
  if (clipped.length >= 2) return clipped.join(" ");
  const fallback = [detectedBrand(brand), itemType.trim()].filter(Boolean).join(" ");
  return fallback || clipped.join(" ") || "resale item";
}

/**
 * Brand, then model or line, then item type, then colour.
 * A detected brand always leads, even when confidence is below the trust line.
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
  const brand = detectedBrand(input.brand);
  const itemType = primaryItemType(input.itemType);
  const parts: string[] = [];
  if (brand) {
    pushUnique(parts, brand);
    pushUnique(parts, input.productLine);
    pushUnique(parts, itemType);
    pushUnique(parts, input.colour);
  } else {
    pushUnique(parts, input.colour);
    pushUnique(parts, input.productLine);
    for (const token of materialTokens(input.material)) pushUnique(parts, token);
    pushUnique(parts, itemType);
  }
  if (brand) {
    for (const token of materialTokens(input.material)) pushUnique(parts, token);
  }

  let query = parts.join(" ").trim();
  const model = (input.modelQuery ?? "").trim();
  if (model && !isWeakSearchQuery(model) && (!brand || queryContainsBrand(model, brand))) {
    query = `${query} ${model}`.trim();
  }

  if (brand && !queryContainsBrand(query, brand)) {
    query = `${brand} ${query}`.trim();
  }
  if (itemType && !query.toLowerCase().includes(itemType.trim().toLowerCase().split(/\s+/).pop() ?? "")) {
    query = `${query} ${itemType}`.trim();
  }
  if (input.productLine && !query.toLowerCase().includes(input.productLine.trim().toLowerCase())) {
    query = `${brand} ${input.productLine} ${query}`.trim();
  }
  query = query.replace(/\bunknown\b/gi, " ");
  if (isWeakSearchQuery(query)) {
    query = [brand, input.productLine, itemType || "clothing"].filter(Boolean).join(" ");
  }
  return stripPlaceholderQuery(keepOneItemType(cleanSearchQuery(query, brand, itemType, input.productLine), itemType));
}

const ITEM_TYPE_HINTS = [
  "casserole dish",
  "casserole",
  "jacket",
  "coat",
  "jeans",
  "hoodie",
  "jumper",
  "dress",
  "shirt",
  "trainers",
  "boots",
  "mug",
  "plate",
  "bag",
  "drill",
];

/** Quick item-type guess from OCR so pricing can start before the model returns. */
export function itemTypeFromText(text: string): string {
  const hay = text.toLowerCase();
  for (const hint of ITEM_TYPE_HINTS) {
    if (hay.includes(hint)) return hint;
  }
  return "";
}

export function needsSecondPass(input: {
  brand: string;
  brandConfidence: number;
  searchQuery: string;
  ocrBrand: string;
}): boolean {
  const brand = detectedBrand(input.brand);
  const ocr = detectedBrand(input.ocrBrand);
  // OCR or logo saw a brand the model did not resolve.
  if (ocr && (!brand || ocr.toLowerCase() !== brand.toLowerCase())) return true;
  // Model guessed a brand but is not confident. Unbranded Unknown is left alone.
  if (brand && input.brandConfidence > 0 && input.brandConfidence < 0.55) return true;
  return false;
}
