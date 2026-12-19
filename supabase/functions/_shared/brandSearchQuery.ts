/**
 * Pricing search text for a photo scan.
 * A missing brand is searched by item type and attributes.
 * Placeholder or description text is never treated as the brand.
 */

export const BRAND_TRUST_CONFIDENCE = 0.7;

const PLACEHOLDERS = new Set([
  "unknown",
  "unknown brand",
  "n/a",
  "na",
  "none",
  "unbranded",
  "no brand",
  "not visible",
  "unclear",
  "generic",
  "unbranded item",
]);

const ITEM_WORD =
  /\b(?:bags?|jackets?|jeans|boots?|shirts?|dresses|coats?|hoodies?|trainers?|shoes?|skirts?|trousers|jumpers?|knits?|knitwear)\b/i;

const NAMED_LINES: RegExp[] = [
  /\bair\s+force(?:\s+1)?\b/i,
  /\bair\s+max(?:\s+\d{1,3})?\b/i,
  /\bair\s+jordan(?:\s+\d{1,2})?\b/i,
  /\bstan\s+smith\b/i,
  /\bchuck\s+taylor\b/i,
  /\bold\s+skool\b/i,
  /\bsuperstar\b/i,
  /\bgazelle\b/i,
  /\bsamba\b/i,
];

const YEAR = /^(?:19|20)\d{2}$/;

export interface PricingSearch {
  /** Brand used in the marketplace query. Empty when it should not be trusted. */
  brand: string;
  /** What the model or label read, including a low-confidence guess. */
  brandGuess: string;
  brandNeedsCheck: boolean;
  productLine: string;
  query: string;
}

export function isPlaceholderBrand(value: string): boolean {
  const text = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (!text) return true;
  if (text.includes("brand unclear")) return true;
  if (/\(\s*brand\b/i.test(value)) return true;
  return PLACEHOLDERS.has(text);
}

/** A sentence about the garment, not a brand name. */
export function looksLikeItemDescription(value: string): boolean {
  const words = value.trim().split(/\s+/).filter(Boolean);
  return words.length >= 4 && ITEM_WORD.test(value);
}

export function readConfidence(value: unknown): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n > 1 ? Math.min(1, n / 100) : Math.min(1, n);
}

function attribute(value: unknown): string {
  const text = String(value ?? "").trim();
  if (!text || isPlaceholderBrand(text) || looksLikeItemDescription(text)) return "";
  if (text.toLowerCase() === "unisex") return "";
  return text;
}

function dedupe(parts: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const cleaned = part.trim();
    const key = cleaned.toLowerCase();
    if (!cleaned || seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

/** Model or product-line text such as 1460, 501, or Air Max. Years and sizes are left out. */
export function productLineFromText(raw: string): string {
  const text = raw
    .replace(/\bUK\s*\d{1,2}\b/gi, " ")
    .replace(/\bEU\s*\d{2}\b/gi, " ")
    .replace(/\b\d{2}\s*[xX/]\s*\d{2}\b/g, " ")
    .replace(/\b\d{1,3}\s*%\s*[a-zA-Z][a-zA-Z ]{0,24}/g, " ");
  for (const pattern of NAMED_LINES) {
    const named = text.match(pattern);
    if (named) return named[0].replace(/\s+/g, " ").trim();
  }
  const num = text.match(/\b(\d{3,4})\b/);
  if (num && !YEAR.test(num[1])) return num[1];
  return "";
}

function stripToken(value: string, token: string): string {
  if (!token) return value;
  return value.replace(new RegExp(`\\b${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"), " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildPricingSearch(ai: Record<string, unknown>): PricingSearch {
  const rawBrand = String(ai.brand_name ?? "").trim();
  const storedGuess = attribute(ai.brand_guess);
  const rawUnusable = isPlaceholderBrand(rawBrand) || looksLikeItemDescription(rawBrand);
  const guess = storedGuess || (rawUnusable ? "" : rawBrand);
  const confidence = readConfidence(ai.brand_confidence);
  // A saved brand_guess equal to a usable brand_name is the trusted brand written
  // back for the next scan, not a low-confidence guess waiting on staff.
  // A guess stored against Unknown / a description stays out of the price query.
  const guessAgreesWithBrand =
    storedGuess !== "" &&
    !rawUnusable &&
    storedGuess.toLowerCase() === rawBrand.toLowerCase();
  const trusted =
    !rawUnusable &&
    guess !== "" &&
    confidence >= BRAND_TRUST_CONFIDENCE &&
    (storedGuess === "" || guessAgreesWithBrand);

  const explicitLine = attribute(ai.product_line) || attribute(ai.model_name) || attribute(ai.model);
  let itemType = attribute(ai.item_type);
  const lineSource = [explicitLine, rawUnusable ? "" : rawBrand, itemType, attribute(ai.style)]
    .filter(Boolean)
    .join(" ");
  const productLine = explicitLine || productLineFromText(lineSource);
  if (productLine && itemType) itemType = stripToken(itemType, productLine);

  const descriptionHint = rawUnusable
    ? rawBrand.replace(/\s*\(\s*brand unclear\s*\)\s*/gi, " ").replace(/\s+/g, " ").trim()
    : "";
  const hint = descriptionHint && !isPlaceholderBrand(descriptionHint) ? descriptionHint : "";

  const sub = attribute(ai.sub_brand);
  const parts = dedupe([
    trusted ? guess : "",
    productLine,
    sub && sub.toLowerCase() !== guess.toLowerCase() ? sub : "",
    attribute(ai.colour),
    itemType,
    hint,
    attribute(ai.gender),
    attribute(ai.style),
    attribute(ai.category),
    attribute(ai.era),
    attribute(ai.material),
  ]);

  return {
    brand: trusted ? guess : "",
    brandGuess: guess,
    brandNeedsCheck: guess !== "" && !trusted,
    productLine,
    query: parts.join(" ").trim() || itemType || "clothing",
  };
}

/** Label for the screen. Never a description with "(brand unclear)". */
export function displayBrand(ai: Record<string, unknown>): string {
  const search = buildPricingSearch(ai);
  return search.brandGuess || "Unknown brand";
}

export function shopPricingQuery(input: {
  brand: string;
  brandConfirmed: boolean;
  productLine: string;
  categoryLabel: string;
  style: string;
  material: string;
}): string {
  const brand = input.brandConfirmed && !isPlaceholderBrand(input.brand) && !looksLikeItemDescription(input.brand)
    ? input.brand.trim()
    : "";
  const parts = dedupe([
    brand,
    productLineFromText(input.productLine) || attribute(input.productLine),
    attribute(input.categoryLabel),
    attribute(input.style),
    attribute(input.material),
  ]);
  return parts.join(" ").trim() || attribute(input.categoryLabel) || "clothing";
}
