/**
 * Scan pipeline helpers — Google Vision query refinement (not identification) + platform timeouts.
 */
import { webDetectProductFromScanBase64 } from "./googleVisionWebDetection.ts";
import {
  GOOGLE_VISION_QUERY_MIN_CONFIDENCE,
  mergeVisionSearchQuery,
} from "./visionQueryMerge.ts";

export { GOOGLE_VISION_QUERY_MIN_CONFIDENCE, mergeVisionSearchQuery };
export {
  isRejectedVisionLabel,
  searchQueryStrength,
  specificVisionTokens,
  VISION_QUERY_STOPLIST,
} from "./visionQueryMerge.ts";

export const PLATFORM_SCRAPE_TIMEOUT_MS = 5_000;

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

/** Max 5 words, brand first — strips size/colour/condition from a Google Vision product label. */
export function buildOptimizedSearchQuery(productName: string, brandHint: string): string {
  const brand = brandHint.trim() || productName.split(/[\s\-\/]+/)[0] || "";
  const text = productName.replace(/\b(19|20)\d{2}\b/g, " ");
  const tokens = text.split(/[\s\-\/x]+/).filter(Boolean);
  const brandTokens = brand.toLowerCase().split(/\s+/).filter(Boolean);
  const filtered: string[] = [];

  for (const tok of tokens) {
    const t = tok.toLowerCase();
    if (brandTokens.some((b) => b === t || (b.length > 2 && t.includes(b)))) continue;
    if (SIZE_WORDS.has(t) || /^\d{1,2}$/.test(t) || /^\d{2}w$/i.test(t)) continue;
    if (COLOUR_WORDS.has(t)) continue;
    if (CONDITION_WORDS.has(t)) continue;
    if (GENERIC_WORDS.has(t)) continue;
    if (/^(19|20)\d{2}$/.test(t)) continue;
    if (t.length < 2) continue;
    if (/^t-?shirts?$/i.test(tok)) {
      filtered.push("Tee");
      continue;
    }
    filtered.push(tok.charAt(0).toUpperCase() + tok.slice(1).toLowerCase());
  }

  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const part of [brand, ...filtered]) {
    const key = part.toLowerCase();
    if (!part || seen.has(key)) continue;
    seen.add(key);
    deduped.push(part);
    if (deduped.length >= 5) break;
  }
  return deduped.join(" ").trim();
}

export interface SearchQueryRefinementResult {
  searchQuery: string;
  productName: string | null;
  googleVisionConfidence: number;
  queryRefinedByGoogleVision: boolean;
}

/**
 * Step 3 — Google Vision WEB_DETECTION for search query refinement only.
 * Never overrides Claude identification fields.
 */
export async function refineSearchQueryWithGoogleVision(
  primaryB64: string,
  primaryMime: string,
  claudeBrandName: string,
  claudeFallbackQuery: string,
  logoEvidence?: { brand: string; confidence: number; detectedBrandConfidence?: number },
): Promise<SearchQueryRefinementResult> {
  const keepOriginal = (partial?: Partial<SearchQueryRefinementResult>): SearchQueryRefinementResult => ({
    searchQuery: claudeFallbackQuery,
    productName: partial?.productName ?? null,
    googleVisionConfidence: partial?.googleVisionConfidence ?? 0,
    queryRefinedByGoogleVision: false,
  });

  try {
    const gv = await webDetectProductFromScanBase64(primaryB64, primaryMime);
    const label = gv.bestGuessLabel?.trim() ?? "";
    if (label && gv.confidence >= GOOGLE_VISION_QUERY_MIN_CONFIDENCE) {
      const merged = mergeVisionSearchQuery({
        originalQuery: claudeFallbackQuery,
        detectedBrand: claudeBrandName,
        visionLabel: label,
        visionConfidence: gv.confidence,
        visionLogoBrand: logoEvidence?.brand,
        visionLogoConfidence: logoEvidence?.confidence,
        detectedBrandConfidence: logoEvidence?.detectedBrandConfidence,
      });
      if (merged.refined) {
        console.log("[Pipeline] Google Vision query refinement — added specific labels");
        return {
          searchQuery: merged.searchQuery,
          productName: label,
          googleVisionConfidence: gv.confidence,
          queryRefinedByGoogleVision: true,
        };
      }
      console.log("[Pipeline] Google Vision query refinement — kept the stronger original query");
      return {
        searchQuery: merged.searchQuery || claudeFallbackQuery,
        productName: label,
        googleVisionConfidence: gv.confidence,
        queryRefinedByGoogleVision: false,
      };
    }
    console.log("[Pipeline] Google Vision unavailable — using Claude Vision query");
    return keepOriginal({
      productName: label || null,
      googleVisionConfidence: gv.confidence,
    });
  } catch (e) {
    console.warn(
      "[Pipeline] Google Vision query refinement failed — using Claude Vision query",
      e instanceof Error ? e.message : "unknown",
    );
    console.log("[Pipeline] Google Vision unavailable — using Claude Vision query");
    return keepOriginal();
  }
}

export function fingerprintCacheConfidence(row: {
  metadata?: unknown;
  google_vision_confidence?: unknown;
  cached_result?: unknown;
}): number {
  if (typeof row.google_vision_confidence === "number") {
    return row.google_vision_confidence;
  }
  const meta = row.metadata;
  if (meta && typeof meta === "object" && !Array.isArray(meta)) {
    const gv = (meta as Record<string, unknown>).google_vision_confidence;
    if (typeof gv === "number") return gv;
  }
  const cached = row.cached_result;
  if (cached && typeof cached === "object" && !Array.isArray(cached)) {
    const c = cached as Record<string, unknown>;
    const comp = c.comparables_overall_confidence;
    if (typeof comp === "number") return comp / 100;
  }
  return 1;
}

export async function withPlatformTimeout<T>(
  label: string,
  promise: Promise<T>,
  ms = PLATFORM_SCRAPE_TIMEOUT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timeout after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
