/**
 * AI vision + marketplace scrape pipeline.
 * Edge secrets: ANTHROPIC_API_KEY, EBAY_APP_ID + EBAY_CERT_ID (Browse API), SCRAPINGBEE_API_KEY (Vinted/Depop only),
 * SUPABASE_URL, SUPABASE_ANON_KEY,
 * SUPABASE_SERVICE_ROLE_KEY (required for `scan_identification_cache` + reliable `scans` insert + **plan RPM / `rate_limit_consume`**),
 * optional IMGBB_API_KEY (preferred; IMGBB_KEY fallback),
 * optional GOOGLE_VISION_API_KEY (WEB_DETECTION search query refinement after Claude Vision; skipped when unset).
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  fingerprintFromMultipleScanBase64,
  IDENT_CACHE_SCHEMA_VERSION,
  IDENT_CACHE_TTL_MS,
  isIdentificationPayloadUsable,
  mergeIdentificationFromCache,
  pickIdentificationPayload,
} from "./_shared/identificationCache.ts";
import { isValidFingerprintId, itemFingerprintFromAi } from "./_shared/generateFingerprintId.ts";
import { browserPreflightResponse, corsHeadersForRequest, jsonResponse } from "./_shared/cors.ts";
import { pickBody } from "./_shared/sanitizeBody.ts";
import { validateScanImageInput, type ValidatedScanImage } from "./_shared/imageValidation.ts";
import { enforceUserRateLimit, RATE_LIMIT_SLUG_ANALYSE_ITEM } from "./_shared/rateLimit.ts";
import { withRequestLog, type RequestLogHandle } from "./_shared/requestLog.ts";
import { recordScanFailureStreak } from "./_shared/scanFailureStreak.ts";
import { calculateFlipScore, resolveSoldVelocity } from "./_shared/flipScore.ts";
import { calculateMScore, mScoreTierFromBrandRow } from "./_shared/calculateMScore.ts";
import {
  MIN_EBAY_SOLD_COMPS_FOR_DISPLAY,
  resolveEbayCompCount,
  shouldSkipVintedDepop,
  shouldSuppressResaleDisplay,
} from "./_shared/ebayCompsTrust.ts";
import { buildPricingSearch, readConfidence, type PricingSearch } from "../_shared/brandSearchQuery.ts";
import { deriveMarketPrices, extractPlatformMarketData, type MarketListing, type PlatformMarketResult } from "./_shared/marketVisionScrape.ts";
import { readItemWhitelist } from "../_shared/itemWhitelistRead.ts";
import {
  collectComparableDiscards,
  findBestComparables,
  type FindBestComparablesResult,
} from "./_shared/findBestComparables.ts";
import {
  refineSearchQueryWithGoogleVision,
  withPlatformTimeout,
} from "./_shared/scanPipeline.ts";
import {
  anthropicKey,
  ebayAppIdDiag,
  ebayCertIdDiag,
  imgbbKey,
  logEdgeSecretsAtStartup,
  scrapingBeeKeyDiag,
} from "./_shared/edgeSecrets.ts";
import {
  buildCompletePipelineReport,
  buildFailedReport,
  E,
  pipelineErrorFromStatus,
  pipelineJsonError,
} from "./_shared/pipelineDiagnostics.ts";

const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";

logEdgeSecretsAtStartup("analyse-item");

async function getUserIdFromJwt(
  supabaseUrl: string,
  supabaseAnonKey: string,
  req: Request,
): Promise<string | null> {
  if (!supabaseUrl || !supabaseAnonKey) return null;
  const authHeader = req.headers.get("Authorization") ?? req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;
  const jwt = authHeader.slice("Bearer ".length).trim();
  if (!jwt) return null;
  const authClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
  const { data: { user }, error } = await authClient.auth.getUser();
  if (error || !user?.id) {
    console.warn("getUser: session not resolved");
    return null;
  }
  return user.id;
}

/**
 * Resolve auth user id without a round-trip when getUser() fails (timeouts, transient auth errors).
 * Only trusts the JWT `sub` after an optional exp check — same id PostgREST uses for RLS.
 */
function decodeJwtSub(req: Request): string | null {
  const authHeader = req.headers.get("Authorization") ?? req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const payloadB64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const pad = payloadB64.length % 4;
    const padded = pad ? payloadB64 + "=".repeat(4 - pad) : payloadB64;
    const payload = JSON.parse(atob(padded)) as { sub?: unknown; exp?: unknown };
    const sub = typeof payload.sub === "string" && payload.sub.length > 0 ? payload.sub : null;
    if (!sub) return null;
    if (typeof payload.exp === "number" && payload.exp * 1000 < Date.now()) {
      console.warn("decodeJwtSub: access token expired");
      return null;
    }
    return sub;
  } catch {
    console.warn("decodeJwtSub: failed to parse JWT payload");
    return null;
  }
}

const ANALYSE_ITEM_BODY_KEYS = [
  "imageBase64",
  "image_base64",
  "mimeType",
  "image_type",
  "user_id",
  "stream",
  "mode",
  "buy_price",
  "partner_shop_id",
  "partnerShopId",
  "images",
  "fingerprint_id",
  "fingerprint",
  "compare_identify_only",
  "compare_pipeline_mode",
  "compare_dry_run",
  "charity_floor",
] as const;

function isServiceRoleRequest(req: Request): boolean {
  const auth = (req.headers.get("Authorization") ?? req.headers.get("authorization") ?? "").trim();
  if (!auth.startsWith("Bearer ")) return false;
  const token = auth.slice("Bearer ".length).trim();
  if (!token) return false;

  // Exact match against injected service key (primary path).
  const serviceKey = (
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
    Deno.env.get("SB_KEY") ??
    ""
  ).trim();
  if (serviceKey && token === serviceKey) return true;

  // Fallback: decode JWT and check role claim (handles whitespace/encoding diffs).
  try {
    const parts = token.split(".");
    if (parts.length < 2) return false;
    const pad = parts[1].length % 4;
    const padded = parts[1].replace(/-/g, "+").replace(/_/g, "/") + (pad ? "=".repeat(4 - pad) : "");
    const payload = JSON.parse(atob(padded)) as { role?: string; ref?: string };
    const projectRef = (Deno.env.get("SUPABASE_URL") ?? "").match(/\/\/([^.]+)\./)?.[1] ?? "";
    return payload.role === "service_role" && (!projectRef || !payload.ref || payload.ref === projectRef);
  } catch {
    return false;
  }
}

/**
 * Schema version for `item_fingerprints.cached_result` payloads.
 * v3 drops v2 rows: those were keyed off description-style brand text.
 */
const FINGERPRINT_RESULT_CACHE_SCHEMA_VERSION = 3;

/** Same multipliers as `src/pages/scan/page.tsx` — used when live eBay median is missing. */
const CONDITION_MULTIPLIER: Record<string, number> = {
  LIKE_NEW: 1.0,
  GOOD: 0.85,
  LIGHT_WEAR: 0.72,
  FADED: 0.55,
  CRACKED_LOGO: 0.45,
  STAINS: 0.35,
  HEAVY_WEAR: 0.30,
};

interface EbayListing {
  title: string;
  price: number;
  image_url: string;
  listing_url: string;
  days_ago: number | null;
}

function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function positiveBrandBaseline(brandData: Record<string, unknown> | null): number {
  const raw = brandData ? Number(brandData.baseline_resale_gbp ?? 40) : 40;
  return Number.isFinite(raw) && raw > 0 ? raw : 40;
}

function platformPricesFromResult(
  prices: number[],
  listings: Array<{ price: number }>,
): number[] {
  if (prices.length > 0) return prices;
  return deriveMarketPrices(listings.map((l) => l.price));
}

function brandPlatformMidpoint(
  brandData: Record<string, unknown> | null,
  minKey: string,
  maxKey: string,
): number {
  if (!brandData) return 0;
  const min = Number(brandData[minKey] ?? 0);
  const max = Number(brandData[maxKey] ?? 0);
  if (Number.isFinite(min) && Number.isFinite(max) && min > 0 && max > 0) {
    return (min + max) / 2;
  }
  if (Number.isFinite(max) && max > 0) return max;
  if (Number.isFinite(min) && min > 0) return min;
  return 0;
}

function clampResaleGbp(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 25;
  return Math.max(1, Math.round(value));
}

function resolveResaleGbp(args: {
  ebayPrices: number[];
  vintedPrices: number[];
  depopPrices: number[];
  ebayListingPrices: number[];
  ebayAverageSoldPrice: number | null;
  ebaySoldCount: number;
  brandData: Record<string, unknown> | null;
  brandBaseline: number;
  conditionMult: number;
}): { resaleGbp: number; usedLiveEbay: boolean } {
  const ebayFromScrape = deriveMarketPrices(args.ebayPrices);
  const ebayMedian = median(ebayFromScrape);
  if (ebayFromScrape.length > 0 && ebayMedian > 0) {
    return { resaleGbp: clampResaleGbp(ebayMedian), usedLiveEbay: true };
  }

  if (
    args.ebaySoldCount >= MIN_EBAY_SOLD_COMPS_FOR_DISPLAY &&
    args.ebayAverageSoldPrice != null &&
    args.ebayAverageSoldPrice > 0
  ) {
    return {
      resaleGbp: clampResaleGbp(args.ebayAverageSoldPrice),
      usedLiveEbay: true,
    };
  }

  const fromEbayCards = median(deriveMarketPrices(args.ebayListingPrices));
  if (fromEbayCards > 0) {
    return { resaleGbp: clampResaleGbp(fromEbayCards), usedLiveEbay: true };
  }

  const vintedMed = median(deriveMarketPrices(args.vintedPrices));
  if (vintedMed > 0) return { resaleGbp: clampResaleGbp(vintedMed), usedLiveEbay: false };

  const depopMed = median(deriveMarketPrices(args.depopPrices));
  if (depopMed > 0) return { resaleGbp: clampResaleGbp(depopMed), usedLiveEbay: false };

  const ebayBrandMid = brandPlatformMidpoint(args.brandData, "ebay_min", "ebay_max");
  if (ebayBrandMid > 0) {
    return {
      resaleGbp: clampResaleGbp(ebayBrandMid * args.conditionMult),
      usedLiveEbay: false,
    };
  }

  const vintedBrandMid = brandPlatformMidpoint(args.brandData, "vinted_min", "vinted_max");
  if (vintedBrandMid > 0) {
    return {
      resaleGbp: clampResaleGbp(vintedBrandMid * args.conditionMult),
      usedLiveEbay: false,
    };
  }

  const fallback = Math.round(Math.max(15, args.brandBaseline * args.conditionMult));
  return { resaleGbp: clampResaleGbp(fallback), usedLiveEbay: false };
}

function buildMarginFromResale(
  resaleGbp: number,
  buyPriceNum: number,
): {
  resale_gbp: number;
  platform_fee_rate: number;
  platform_fee_gbp: number;
  shipping_gbp: number;
  margin_buffer_gbp: number;
  buy_price_gbp: number | null;
  net_profit_gbp: number | null;
  max_buy_price_gbp: number;
  roi_percent: number | null;
} {
  const PLATFORM_FEE_RATE = 0.12;
  const SHIPPING_GBP = 4;
  const MARGIN_BUFFER_GBP = 10;
  const resale = clampResaleGbp(resaleGbp);
  const platformFeeGbp = Math.round(resale * PLATFORM_FEE_RATE);
  const maxBuyPriceGbp = Math.max(
    0,
    Math.round(resale - platformFeeGbp - SHIPPING_GBP - MARGIN_BUFFER_GBP),
  );
  const netProfitGbp =
    buyPriceNum > 0 ? Math.round(resale - buyPriceNum - platformFeeGbp - SHIPPING_GBP) : null;
  const roiPercent =
    buyPriceNum > 0 ? Math.round(((resale - buyPriceNum) / buyPriceNum) * 100) : null;
  return {
    resale_gbp: resale,
    platform_fee_rate: PLATFORM_FEE_RATE,
    platform_fee_gbp: platformFeeGbp,
    shipping_gbp: SHIPPING_GBP,
    margin_buffer_gbp: MARGIN_BUFFER_GBP,
    buy_price_gbp: buyPriceNum > 0 ? buyPriceNum : null,
    net_profit_gbp: netProfitGbp,
    max_buy_price_gbp: maxBuyPriceGbp,
    roi_percent: roiPercent,
  };
}

function parseAiJsonObject(rawText: string): Record<string, unknown> {
  let cleaned = rawText.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first !== -1 && last > first) cleaned = cleaned.slice(first, last + 1);
  return JSON.parse(cleaned) as Record<string, unknown>;
}

interface PricedIdentification {
  ai: Record<string, unknown>;
  pricing: PricingSearch;
  /** Trusted brand, or "Unknown" when the read should not enter the price query. */
  brandName: string;
}

/** Normalise vision JSON with brandSearchQuery. Low-confidence brands stay in brand_guess. */
function applyPricingFields(ai: Record<string, unknown>): PricedIdentification {
  const pricing = buildPricingSearch(ai);
  const brandName = pricing.brand || "Unknown";
  return {
    pricing,
    brandName,
    ai: {
      ...ai,
      brand_name: brandName,
      brand_guess: pricing.brandGuess,
      product_line: pricing.productLine,
      brand_needs_check: pricing.brandNeedsCheck,
      brand_confidence: readConfidence(ai.brand_confidence),
    },
  };
}

const VISION_MODEL = "claude-sonnet-4-6";

const VISION_PROMPT = `You are an expert vintage and streetwear grader. You may receive 1–3 photos of the same clothing item from different angles — treat them as one item and merge your conclusions into a single assessment.

CRITICAL for brand_name:
- Read every visible word: neck/care labels, chest/back prints, sleeve tags, tongue/heel text on shoes, wash tags, size tabs.
- If you can read ANY brand-like text (Nike, Carhartt, "Champion", team names, spellings), use that exact string for brand_name — do NOT output "Unknown" while legible branding exists.
- brand_name is ONLY the brand. Never put a description, item type, colour, or the words "brand unclear" in brand_name.
- If only a team, league, or collaboration is visible, put that in sub_brand and put the parent brand in brand_name when you know it.
- If truly no readable brand, set brand_name to "Unknown" and brand_confidence below 0.4. Still fill item_type, category, colour, gender, and product_line from the photo.
- If the brand is partly readable or you are guessing, keep your best brand_name but set brand_confidence below 0.7.

CRITICAL for product_line:
- product_line is the model or product line when it is readable: "1460", "501", "Air Force 1", "Stan Smith".
- Keep it even when you also know the garment. Dr Martens 1460 → brand_name "Dr Martens", product_line "1460", item_type "boot". Levi's 501 → brand_name "Levi's", product_line "501", item_type "jeans".
- Do not replace a visible model with a generic name such as "Snow Boot". item_type stays the garment. The model stays in product_line.
- Empty string when no model or product line is visible.

CRITICAL for size_label:
- If a printed size tag, neck label size, or care-label size is clearly visible (e.g. "M", "L", "UK 10", "32W 32L", "EU 42"), copy it exactly into size_label.
- If no size is visible on any photo, set size_label to an empty string.

Return JSON only — no markdown fences, no commentary. Single JSON object:
{
  "brand_name": "main brand e.g. Dr Martens — or Unknown when no brand is readable",
  "sub_brand": "team, collection or sub-label visible on item e.g. Philadelphia Eagles — empty string if none",
  "product_line": "model or product line e.g. 1460, 501, Air Max — empty string if none",
  "brand_confidence": 0.0,
  "condition_grade": "LIKE_NEW",
  "item_type_bucket": "MED",
  "trend_score": 5,
  "colour": "primary colour e.g. green, black, white",
  "gender": "mens, womens, or unisex",
  "item_type": "specific item e.g. jersey, hoodie, t-shirt, jacket, jeans, trainers",
  "style": "style descriptor if clearly visible e.g. retro, vintage, oversized, slim fit, tie-dye — empty string if generic",
  "category": "sport league or fashion category if visible e.g. NFL, NBA, NHL, streetwear, workwear — empty string if unclear",
  "era": "decade or era if identifiable e.g. 90s, 2000s, vintage — empty string if unknown",
  "size_label": "visible size text e.g. M, UK 10, 32x32 — empty string if no tag visible"
}
Condition must be one of: LIKE_NEW, GOOD, LIGHT_WEAR, FADED, CRACKED_LOGO, STAINS, HEAVY_WEAR
Item type bucket must be one of: HIGH, MED, LOW
brand_confidence: 0.0–1.0 based on how clearly the brand is visible.`;

async function uploadToImgbb(cleanBase64: string): Promise<string> {
  const ik = imgbbKey();
  if (!ik) {
    console.warn("ImgBB key missing — image_url will be empty");
    return "";
  }
  try {
    const imgbbForm = new FormData();
    imgbbForm.append("image", cleanBase64);
    const imgbbRes = await fetch(`https://api.imgbb.com/1/upload?key=${ik}`, {
      method: "POST",
      body: imgbbForm,
    });
    if (imgbbRes.ok) {
      const imgbbData = await imgbbRes.json();
      const url = imgbbData?.data?.url ?? "";
      console.log("ImgBB upload ok");
      return url;
    }
    const errBody = await imgbbRes.text();
    console.error("ImgBB upload failed:", imgbbRes.status, "body_len", errBody.length);
  } catch (e) {
    console.error("ImgBB upload error:", e instanceof Error ? e.message : "unknown");
  }
  return "";
}

function fetchClaudeVisionBatch(images: ValidatedScanImage[]): Promise<Response> {
  const content: Array<
    | { type: "image"; source: { type: "base64"; media_type: string; data: string } }
    | { type: "text"; text: string }
  > = [];
  for (const img of images) {
    content.push({
      type: "image",
      source: { type: "base64", media_type: img.mimeType, data: img.cleanBase64 },
    });
  }
  content.push({ type: "text", text: VISION_PROMPT });
  return fetch(ANTHROPIC_API_URL, {
    method: "POST",
    headers: {
      "x-api-key": anthropicKey(),
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: VISION_MODEL,
      max_tokens: 1024,
      messages: [{ role: "user", content }],
    }),
  });
}

function isUuidString(s: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s.trim());
}

/**
 * Optional `partner_shop_id` on the request body: only persisted when the resolved
 * `insertUserId` is a partner and `profiles.partner_shop_id` matches (validated server-side).
 */
async function validatedPartnerShopIdForInsert(
  adminClient: SupabaseClient,
  insertUserId: string | null,
  body: Record<string, unknown>,
  req: Request,
): Promise<string | null> {
  const raw = body.partner_shop_id ?? body.partnerShopId;
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const uuid = String(raw).trim();
  if (!isUuidString(uuid)) {
    throw new Response(JSON.stringify({ error: "Invalid partner_shop_id format" }), {
      status: 400,
      headers: { ...corsHeadersForRequest(req), "Content-Type": "application/json" },
    });
  }
  if (!insertUserId) {
    throw new Response(JSON.stringify({ error: "partner_shop_id requires a resolved user_id" }), {
      status: 400,
      headers: { ...corsHeadersForRequest(req), "Content-Type": "application/json" },
    });
  }
  const { data: prof, error } = await adminClient
    .from("profiles")
    .select("role, partner_shop_id")
    .eq("id", insertUserId)
    .maybeSingle();
  if (error || !prof) {
    throw new Response(JSON.stringify({ error: "Could not verify profile for partner_shop_id" }), {
      status: 403,
      headers: { ...corsHeadersForRequest(req), "Content-Type": "application/json" },
    });
  }
  const role = typeof prof.role === "string" ? prof.role : "user";
  const shopId = prof.partner_shop_id as string | null | undefined;
  if (role !== "partner" || !shopId || shopId !== uuid) {
    throw new Response(JSON.stringify({ error: "partner_shop_id not permitted for this user" }), {
      status: 403,
      headers: { ...corsHeadersForRequest(req), "Content-Type": "application/json" },
    });
  }
  return uuid;
}

interface FinishScanArgs {
  req: Request;
  body: Record<string, unknown>;
  jwtUserId: string | null;
  bodyUserId: string | undefined;
  aiResult: Record<string, unknown>;
  brandName: string;
  searchQuery: string;
  scanId: string;
  imageUrl: string;
  /** Item fingerprint ID (XXX-XXXXXX) for UI + item_fingerprints lookup. */
  fingerprint: string | null;
  /** SHA-256 hex of scan image bytes — identification cache only. */
  imageFingerprint?: string | null;
  identificationFromCache?: boolean;
  claudeSearchQuery?: string;
  queryRefinedByGoogleVision?: boolean;
  googleVisionQueryConfidence?: number;
  googleVisionProductName?: string | null;
  compareDryRun?: boolean;
}

async function finishScanAfterVision(args: FinishScanArgs): Promise<Record<string, unknown>> {
  const {
    req,
    body,
    jwtUserId,
    bodyUserId,
    aiResult,
    brandName,
    searchQuery: initialSearchQuery,
    scanId,
    imageUrl,
    fingerprint,
    identificationFromCache = false,
    claudeSearchQuery,
    queryRefinedByGoogleVision = false,
    googleVisionQueryConfidence = 0,
    googleVisionProductName = null,
    compareDryRun = false,
  } = args;

  let effectiveSearchQuery = initialSearchQuery;
  const encodedQuery = encodeURIComponent(effectiveSearchQuery);

  const ebayUrl = `https://www.ebay.co.uk/sch/i.html?_nkw=${encodedQuery}&LH_Sold=1&LH_Complete=1`;
  const vintedUrl = `https://www.vinted.co.uk/catalog?search_text=${encodedQuery}&order=relevance`;
  const depopUrl = `https://www.depop.com/search/?q=${encodedQuery}&condition=used`;

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = (
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
    Deno.env.get("SB_KEY") ??
    ""
  ).trim();
  const anonKey = (Deno.env.get("SUPABASE_ANON_KEY") ?? "").trim();
  const authHeader = (req.headers.get("Authorization") ?? req.headers.get("authorization") ?? "").trim();

  let supabase: SupabaseClient;
  if (serviceKey) {
    supabase = createClient(supabaseUrl, serviceKey);
  } else if (authHeader.startsWith("Bearer ") && anonKey) {
    supabase = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    console.log("Using caller JWT for DB (service role unset)");
  } else {
    supabase = createClient(supabaseUrl, anonKey);
    console.error(
      "CRITICAL: No service role and no Bearer token — scans INSERT will fail RLS. Set SUPABASE_SERVICE_ROLE_KEY or call with Authorization: Bearer <access_token>.",
    );
  }

  // Always allow body user_id as fallback: with anon+JWT, RLS WITH CHECK ensures user_id matches auth.uid().
  // Previously the non–service-role branch ignored bodyUserId, so scans were never inserted when getUser()
  // in the edge runtime failed but the client still sent user_id — history stayed empty.
  // Prefer JWT-derived id so row user_id always matches auth.uid() for anon+JWT PostgREST.
  const insertUserId = jwtUserId ?? bodyUserId ?? null;

  let partnerShopIdForRow: string | null = null;
  try {
    partnerShopIdForRow = await validatedPartnerShopIdForInsert(supabase, insertUserId, body, req);
  } catch (e) {
    if (e instanceof Response) throw e;
    throw e;
  }

  const productLineForRelevance = String(aiResult.product_line ?? "").trim();
  const itemTypeForRelevance = [productLineForRelevance, String(aiResult.item_type ?? "").trim()]
    .filter(Boolean)
    .join(" ");
  const trustedBrandLookup = brandName !== "Unknown" && brandName !== "Unknown brand";
  const comparableBrand = trustedBrandLookup ? brandName : "";

  const emptyPlatform = (platform: "ebay" | "vinted" | "depop"): PlatformMarketResult => ({
    platform,
    prices: [],
    listings: [],
    method: platform === "ebay" ? "browse_api" : "regex_fallback",
    soldCount: 0,
    ...(platform === "ebay" ? { lowConfidence: true, averageSoldPrice: null } : {}),
  });

  const scrapePlatform = async (platform: "ebay" | "vinted" | "depop", searchUrl: string) => {
    try {
      return await withPlatformTimeout(
        platform,
        extractPlatformMarketData({
          platform,
          searchUrl,
          searchKeywords: effectiveSearchQuery,
          brandName: comparableBrand,
          itemType: itemTypeForRelevance,
        }),
      );
    } catch (e) {
      console.warn(
        "[Pipeline] platform scrape failed — continuing with other platforms",
        platform,
        e instanceof Error ? e.message : "unknown",
      );
      return emptyPlatform(platform);
    }
  };

  const settled = <T>(promise: Promise<T>) =>
    promise.then(
      (value) => ({ status: "fulfilled" as const, value }),
      (reason) => ({ status: "rejected" as const, reason }),
    );

  const [brandResult, ebayMarket] = await Promise.all([
    settled(Promise.resolve(
      trustedBrandLookup
        ? supabase
          .from("brands")
          .select("brand_name, brand_tier, baseline_resale_gbp, vinted_min, vinted_max, ebay_min, ebay_max, depop_min, depop_max, display_tier")
          .ilike("brand_name", brandName)
          .limit(1)
        : { data: [] as Record<string, unknown>[] | null, error: null },
    )),
    settled(scrapePlatform("ebay", ebayUrl)),
  ]);

  const ebayPreviewCount = ebayMarket.status === "fulfilled"
    ? Math.max(
      ebayMarket.value.prices.length,
      ebayMarket.value.listings.length,
      ebayMarket.value.soldCount ?? 0,
    )
    : 0;
  // Enough eBay comps already price the item. Vinted/Depop HTML is only fetched
  // when that sample is thin, and then under the platform timeout plus the HTML fast path.
  const skipSecondary = shouldSkipVintedDepop(ebayPreviewCount);
  if (skipSecondary) {
    console.log("[Pipeline] skipping Vinted/Depop — eBay comps", ebayPreviewCount);
  }
  const [vintedMarket, depopMarket] = skipSecondary
    ? [
      { status: "fulfilled" as const, value: emptyPlatform("vinted") },
      { status: "fulfilled" as const, value: emptyPlatform("depop") },
    ]
    : await Promise.all([
      settled(scrapePlatform("vinted", vintedUrl)),
      settled(scrapePlatform("depop", depopUrl)),
    ]);

  let ebayM = ebayMarket.status === "fulfilled"
    ? ebayMarket.value
    : emptyPlatform("ebay");
  let vintedM = vintedMarket.status === "fulfilled"
    ? vintedMarket.value
    : emptyPlatform("vinted");
  let depopM = depopMarket.status === "fulfilled"
    ? depopMarket.value
    : emptyPlatform("depop");

  if (ebayMarket.status === "rejected") {
    console.error("[Pipeline] eBay pipeline error:", ebayMarket.reason);
  }
  if (vintedMarket.status === "rejected") {
    console.error("[Pipeline] Vinted pipeline error:", vintedMarket.reason);
  }
  if (depopMarket.status === "rejected") {
    console.error("[Pipeline] Depop pipeline error:", depopMarket.reason);
  }

  let brandData: Record<string, unknown> | null = null;
  if (brandResult.status === "fulfilled") {
    const { data, error } = brandResult.value as { data: Record<string, unknown>[] | null; error: unknown };
    if (error) {
      const err = error as { code?: string; message?: string };
      console.error("Supabase brand lookup error:", err?.code, err?.message);
    }
    brandData = data && data.length > 0 ? data[0] : null;
  }
  console.log("Brand data found:", !!brandData);

  const condRawEarly = String(aiResult.condition_grade ?? "GOOD").toUpperCase();
  const condGradeEarly = [
    "LIKE_NEW",
    "GOOD",
    "LIGHT_WEAR",
    "FADED",
    "CRACKED_LOGO",
    "STAINS",
    "HEAVY_WEAR",
  ].includes(condRawEarly)
    ? condRawEarly
    : "GOOD";

  let comparablesResult: FindBestComparablesResult | null = null;
  const comparableItemDetails = {
    brand: comparableBrand,
    type: itemTypeForRelevance,
    colour: String(aiResult.colour ?? ""),
    condition: condGradeEarly,
    size: String(aiResult.size_label ?? ""),
  };

  try {
    comparablesResult = findBestComparables(
      comparableItemDetails,
      ebayM.listings,
      vintedM.listings,
      depopM.listings,
    );
    console.log(
      "[findBestComparables]",
      JSON.stringify({
        inputs: {
          ebay: ebayM.listings.length,
          vinted: vintedM.listings.length,
          depop: depopM.listings.length,
          brand: comparableBrand.slice(0, 40),
          type: itemTypeForRelevance.slice(0, 30),
        },
        outputs: {
          ebay_top5: comparablesResult.ebay.top5.length,
          vinted_top5: comparablesResult.vinted.top5.length,
          depop_top5: comparablesResult.depop.top5.length,
          passing: comparablesResult.all_passing.length,
          avg: comparablesResult.average_price,
          confidence: comparablesResult.overall_confidence,
        },
      }),
    );

    if (serviceKey && comparablesResult && !compareDryRun) {
      const discards = collectComparableDiscards(
        comparableItemDetails,
        ebayM.listings,
        vintedM.listings,
        depopM.listings,
        comparablesResult,
      );
      if (discards.length > 0) {
        const rows = discards.map((d) => ({
          item_brand: d.item_brand,
          item_type: d.item_type,
          discarded_listing_title: d.discarded_listing_title,
          discarded_price: d.discarded_price,
          match_score: d.match_score,
          platform: d.platform,
        }));
        void supabase.from("comparable_discards").insert(rows).then(({ error }) => {
          if (error) {
            console.warn("[findBestComparables] comparable_discards insert:", error.message);
          }
        });
      }
    }
  } catch (e) {
    console.error(
      "[Pipeline] findBestComparables failed — continuing with raw market averages",
      e instanceof Error ? e.message : "unknown",
    );
  }

  const ebayPrices = platformPricesFromResult(ebayM.prices, ebayM.listings);
  const vintedPrices = platformPricesFromResult(vintedM.prices, vintedM.listings);
  const depopPrices = platformPricesFromResult(depopM.prices, depopM.listings);
  const ebaySoldCount = ebayM.soldCount;

  console.log(
    `Market scrape — eBay: ${ebayPrices.length} (${ebayM.method}), Vinted: ${vintedPrices.length} (${vintedM.method}), Depop: ${depopPrices.length} (${depopM.method})`,
  );

  const ebayAvgLive = median(ebayPrices);
  const vintedAvgLive = median(vintedPrices);
  const depopAvgLive = median(depopPrices);

  const livePrices = {
    ebay: { avg: ebayAvgLive, listings: ebayPrices.length, soldCount: ebaySoldCount, scraped: ebayPrices.length > 0 },
    vinted: { avg: vintedAvgLive, listings: vintedPrices.length, scraped: vintedPrices.length > 0 },
    depop: { avg: depopAvgLive, listings: depopPrices.length, scraped: depopPrices.length > 0 },
  };

  const price_extraction_method = ebayM.method;
  const price_extraction_methods = {
    ebay: ebayM.method,
    vinted: vintedM.method,
    depop: depopM.method,
  };

  const ebayListingCards: EbayListing[] = ebayM.listings.map((l) => ({
    title: l.title,
    price: l.price,
    image_url: l.image_url,
    listing_url: l.listing_url,
    days_ago: l.days_ago,
  }));
  console.log(
    "eBay Finding API:",
    ebayListingCards.length,
    "cards,",
    ebaySoldCount,
    "sold count,",
    "lowConfidence",
    ebayM.lowConfidence ?? false,
    "method:",
    ebayM.method,
  );

  const condGrade = condGradeEarly;

  const buyPriceNum = body.buy_price ? parseFloat(String(body.buy_price)) : 0;
  const brandBaseline = positiveBrandBaseline(brandData);
  const conditionMult = CONDITION_MULTIPLIER[condGrade] ?? 0.7;
  const { resaleGbp: resaleVal, usedLiveEbay: useEbayResale } = resolveResaleGbp({
    ebayPrices,
    vintedPrices,
    depopPrices,
    ebayListingPrices: ebayListingCards.map((c) => c.price),
    ebayAverageSoldPrice: ebayM.averageSoldPrice ?? null,
    ebaySoldCount,
    brandData,
    brandBaseline,
    conditionMult,
  });

  const ebayLiveCompCountVal = resolveEbayCompCount({
    method: ebayM.method,
    soldCount: ebaySoldCount,
    pricesLen: ebayPrices.length,
    listingCardsLen: ebayListingCards.length,
  });
  const insufficientSoldData = shouldSuppressResaleDisplay(ebayLiveCompCountVal);

  let margin = buildMarginFromResale(resaleVal, buyPriceNum);
  if (!insufficientSoldData && margin.resale_gbp <= 0) {
    margin = buildMarginFromResale(
      clampResaleGbp(Math.round(brandBaseline * conditionMult)),
      buyPriceNum,
    );
  }

  if (insufficientSoldData) {
    margin = {
      resale_gbp: 0,
      platform_fee_rate: margin.platform_fee_rate,
      platform_fee_gbp: 0,
      shipping_gbp: margin.shipping_gbp,
      margin_buffer_gbp: margin.margin_buffer_gbp,
      buy_price_gbp: margin.buy_price_gbp,
      net_profit_gbp: null,
      max_buy_price_gbp: 0,
      roi_percent: null,
    };
    livePrices.ebay.avg = ebayAvgLive > 0 ? ebayAvgLive : 0;
    livePrices.ebay.listings = ebayLiveCompCountVal;
    livePrices.ebay.scraped = ebayLiveCompCountVal > 0;
  } else {
    livePrices.ebay.avg = margin.resale_gbp;
    if (ebayListingCards.length > 0 || ebayPrices.length > 0) {
      livePrices.ebay.scraped = true;
      livePrices.ebay.listings = Math.max(
        livePrices.ebay.listings,
        ebayListingCards.length,
        ebayPrices.length,
      );
    }
  }

  const netProfitGbp = margin.net_profit_gbp;
  let listingDecision = (() => {
    if (insufficientSoldData) return "MAYBE" as const;
    if (netProfitGbp === null) return "MAYBE" as const;
    if (netProfitGbp > 10) return "BUY" as const;
    if (netProfitGbp > 0) return "MAYBE" as const;
    return "SKIP" as const;
  })();

  console.log(
    "Resale resolved:",
    insufficientSoldData ? "suppressed" : margin.resale_gbp,
    "ebay_comps",
    ebayLiveCompCountVal,
    "min_required",
    MIN_EBAY_SOLD_COMPS_FOR_DISPLAY,
    "live_ebay",
    useEbayResale,
  );

  const liveListingTotal =
    (livePrices.ebay.listings ?? 0) +
    (livePrices.vinted.listings ?? 0) +
    (livePrices.depop.listings ?? 0);

  const flipInputKeywords = [
    brandName,
    String(aiResult.item_type ?? ""),
    String(aiResult.category ?? ""),
    String(aiResult.style ?? ""),
    String(aiResult.colour ?? ""),
  ].filter((s) => s.trim().length > 0);

  const flipResult = calculateFlipScore({
    ebaySoldCards: ebayListingCards.map((c) => ({ days_ago: c.days_ago })),
    ebayPrices,
    brandRow: brandData,
    condition_grade: condGrade,
    buy_price_gbp: margin.buy_price_gbp,
    net_profit_gbp: margin.net_profit_gbp,
    roi_percent: margin.roi_percent,
    resale_gbp: margin.resale_gbp,
    liveListingTotal,
    soldMarkersOnPage: ebaySoldCount,
    month: new Date().getUTCMonth() + 1,
    itemKeywords: flipInputKeywords,
  });
  flipResult.breakdown.vision_trend_hint = Math.min(
    15,
    Math.max(0, Number(aiResult.trend_score ?? 5) || 5),
  );

  const soldVel = resolveSoldVelocity(
    ebayListingCards.map((c) => ({ days_ago: c.days_ago })),
    ebaySoldCount,
  );
  const sortedPrices = [...ebayPrices].sort((a, b) => a - b);
  const avgPrice =
    sortedPrices.length > 0
      ? sortedPrices.reduce((a, b) => a + b, 0) / sortedPrices.length
      : resaleVal;
  const minPrice = sortedPrices.length > 0 ? sortedPrices[0]! : resaleVal;
  const maxPrice = sortedPrices.length > 0 ? sortedPrices[sortedPrices.length - 1]! : resaleVal;
  const bucketRaw = String(aiResult.item_type_bucket ?? "MED").toUpperCase();
  const itemBucket = ["HIGH", "MED", "LOW"].includes(bucketRaw) ? bucketRaw : "MED";
  const mScoreTier = mScoreTierFromBrandRow(brandData, itemBucket);
  const mScoreResult = calculateMScore({
    soldLast7: soldVel.d7,
    soldLast30: soldVel.d30,
    liveListings: Math.max(1, liveListingTotal),
    avgPrice,
    minPrice,
    maxPrice,
    netProfit: netProfitGbp ?? 0,
    brandTier: mScoreTier,
    conditionGrade: condGrade,
    itemType: String(aiResult.item_type ?? ""),
    brandConfidence: Math.min(1, Math.max(0, Number(aiResult.brand_confidence ?? 0) || 0)),
    buyPrice: buyPriceNum,
    listingCountUsed: ebayPrices.length,
    month: new Date().getUTCMonth() + 1,
  });

  if (comparablesResult) {
    comparablesResult.m_score_recalc = {
      sold_last7: soldVel.d7,
      sold_last30: soldVel.d30,
      live_listings: Math.max(1, liveListingTotal),
      net_profit: netProfitGbp ?? 0,
      brand_tier: mScoreTier,
      condition_grade: condGrade,
      item_type: String(aiResult.item_type ?? ""),
      brand_confidence: Math.min(1, Math.max(0, Number(aiResult.brand_confidence ?? 0) || 0)),
      buy_price: buyPriceNum,
      month: new Date().getUTCMonth() + 1,
    };
  }

  const charityFloor = body.charity_floor === true;
  const canTryScanInsert = supabaseUrl && (serviceKey || anonKey) && !compareDryRun;
  const shouldPersistScan = Boolean(insertUserId) && !compareDryRun && !charityFloor;
  let scanPersist:
    | { ok: true }
    | { ok: false; skipped: true; reason: string }
    | { ok: false; error: { code: string; message: string } };
  let shareToken: string | null = null;

  if (compareDryRun) {
    scanPersist = { ok: false, skipped: true, reason: "compare_dry_run" };
  } else if (charityFloor) {
    scanPersist = { ok: false, skipped: true, reason: "charity_floor" };
  } else if (!canTryScanInsert) {
    console.error("CRITICAL: Supabase URL or public key missing — scan row not persisted");
    scanPersist = { ok: false, skipped: true, reason: "missing_supabase_url_or_anon_key" };
  } else if (!shouldPersistScan) {
    console.warn(
      "Skipping scans insert: could not resolve user_id (Bearer JWT sub / getUser / body user_id with service role).",
    );
    scanPersist = { ok: false, skipped: true, reason: "missing_user_id" };
  } else {
    const userIdForRow = insertUserId as string;

    const scanRecord: Record<string, unknown> = {
      id: scanId,
      user_id: userIdForRow,
      brand_name: brandName,
      brand_confidence: aiResult.brand_confidence ?? 0,
      item_type_bucket: itemBucket,
      condition_grade: condGrade,
      trend_score: Math.min(15, Math.max(0, Number(aiResult.trend_score ?? 5) || 5)),
      flip_score: flipResult.score,
      flip_score_breakdown: flipResult.breakdown,
      m_score: mScoreResult.score,
      m_score_breakdown: mScoreResult,
      buy_price_gbp: buyPriceNum || null,
      expected_resale_gbp: insufficientSoldData ? null : margin.resale_gbp,
      resale_adj_gbp: insufficientSoldData ? null : margin.resale_gbp,
      net_gbp: netProfitGbp,
      profit_gbp: netProfitGbp,
      roi: margin.roi_percent,
      mode: String(body.mode ?? "standard").toUpperCase(),
      platform: "web",
      decision: listingDecision,
      image_url: imageUrl || null,
    };
    if (fingerprint) scanRecord.fingerprint = fingerprint;
    if (partnerShopIdForRow) scanRecord.partner_shop_id = partnerShopIdForRow;

    console.log("scans INSERT attempt", {
      scanId,
      userId: userIdForRow.slice(0, 8),
      serviceRole: Boolean(serviceKey),
      hasAuthHeader: authHeader.startsWith("Bearer "),
    });

    try {
      const { data: insertedScan, error: scanErr } = await supabase
        .from("scans")
        .insert(scanRecord as never)
        .select("id")
        .maybeSingle();

      if (scanErr) {
        console.error("scans INSERT FAILED:", scanErr.code, scanErr.message, "scanId", scanId);
        scanPersist = {
          ok: false,
          error: { code: String(scanErr.code ?? "unknown"), message: String(scanErr.message ?? "insert failed") },
        };
      } else {
        console.log(
          "Scan record saved, id:",
          insertedScan?.id ?? scanId,
          "user",
          userIdForRow.slice(0, 8),
        );
        scanPersist = { ok: true };
        const { data: tokenRow } = await supabase
          .from("scans")
          .select("share_token")
          .eq("id", scanId)
          .maybeSingle();
        const tok = (tokenRow as { share_token?: string } | null)?.share_token;
        if (tok && typeof tok === "string") shareToken = tok;
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error("scans INSERT exception:", msg, "scanId", scanId);
      scanPersist = {
        ok: false,
        error: { code: "exception", message: msg },
      };
    }
  }

  const cacheListings = [
    ...ebayM.listings.map((l) => ({ ...l, platform: "ebay" as const })),
    ...vintedM.listings.map((l) => ({ ...l, platform: "vinted" as const })),
    ...depopM.listings.map((l) => ({ ...l, platform: "depop" as const })),
  ];
  if (cacheListings.length === 0 && ebayListingCards.length > 0) {
    for (const l of ebayListingCards) {
      cacheListings.push({
        title: l.title,
        price: l.price,
        image_url: l.image_url,
        listing_url: l.listing_url,
        days_ago: l.days_ago,
        relevance_score: 0,
        platform: "ebay",
      });
    }
  }

  if (cacheListings.length > 0 && supabaseUrl && (serviceKey || insertUserId) && !compareDryRun && !charityFloor) {
    const rows = cacheListings.map((l) => ({
      scan_id: scanId,
      platform: l.platform,
      title: l.title,
      price_gbp: l.price,
      image_url: l.image_url || null,
      listing_url: l.listing_url || null,
      days_ago: l.days_ago,
      relevance_score: l.relevance_score ?? null,
    }));
    const { error: insertErr } = await supabase.from("listing_cache").insert(rows);
    if (insertErr) {
      console.error("listing_cache insert error:", insertErr.code, insertErr.message);
    } else console.log("listing_cache rows saved:", rows.length);
  }

  console.log("Scan pipeline complete, scanId:", scanId);

  const pipeline_report = buildCompletePipelineReport({
    aiResult,
    brandName,
    insufficientSoldData,
    ebayLiveCompCount: ebayLiveCompCountVal,
    ebayScrapeRejected: ebayMarket.status === "rejected",
    vintedScrapeRejected: vintedMarket.status === "rejected",
    depopScrapeRejected: depopMarket.status === "rejected",
    scrapingBeeConfigured: scrapingBeeKeyDiag().present,
    ebayFindingConfigured: ebayAppIdDiag().present && ebayCertIdDiag().present,
    scanPersist,
    identificationFromCache,
    visionSkipped: identificationFromCache,
  });

  const scrapedAt = new Date().toISOString();
  const usedFallbackResale = insufficientSoldData || !useEbayResale;
  const soldCompPreviews = ebayListingCards.slice(0, 3).map((l, i) => ({
    id: `edge-preview-${scanId.slice(0, 8)}-${i}`,
    scan_id: scanId,
    platform: "ebay",
    title: l.title,
    price_gbp: l.price,
    image_url: l.image_url || null,
    listing_url: l.listing_url || null,
    days_ago: l.days_ago,
  }));

  return {
    ai: aiResult,
    brand: brandData,
    livePrices,
    searchQuery: effectiveSearchQuery,
    search_query_original:
      queryRefinedByGoogleVision && claudeSearchQuery
        ? claudeSearchQuery
        : undefined,
    search_query_web_optimized: queryRefinedByGoogleVision,
    google_vision_used: queryRefinedByGoogleVision,
    google_vision_confidence: queryRefinedByGoogleVision
      ? googleVisionQueryConfidence
      : null,
    product_name: googleVisionProductName,
    optimised_query: effectiveSearchQuery,
    scanId,
    imageUrl,
    margin,
    resale_price: insufficientSoldData ? null : margin.resale_gbp,
    insufficient_sold_data: insufficientSoldData,
    ebay_sold_comp_count: ebayLiveCompCountVal,
    ebay_low_confidence: ebayM.lowConfidence === true || insufficientSoldData,
    ebay_average_sold_price: ebayM.averageSoldPrice ?? null,
    min_sold_comps_required: MIN_EBAY_SOLD_COMPS_FOR_DISPLAY,
    decision: listingDecision,
    fingerprint,
    share_token: shareToken,
    scanPersist,
    scraped_at: scrapedAt,
    used_fallback_resale: usedFallbackResale,
    price_extraction_method,
    price_extraction_methods,
    sold_comp_previews: soldCompPreviews,
    flip_score: flipResult.score,
    flip_score_breakdown: flipResult.breakdown,
    m_score: mScoreResult.score,
    m_score_breakdown: mScoreResult,
    sold_velocity: {
      d7: flipResult.breakdown.sold_velocity.d7,
      d30: flipResult.breakdown.sold_velocity.d30,
    },
    vision_trend_hint: flipResult.breakdown.vision_trend_hint,
    pipeline_report,
    pipeline_primary_code: pipeline_report.primary_code,
    pipeline_issue_category: pipeline_report.issue_category,
    comparables: comparablesResult,
    comparables_average_price: comparablesResult?.average_price ?? null,
    comparables_overall_confidence: comparablesResult?.overall_confidence ?? null,
    whitelist_stats: await readItemWhitelist(
      supabase,
      brandName,
      String(aiResult.item_type ?? ""),
    ),
  };
}

function imageValidationFailure(req: Request, res: Response): Response {
  const status = res.status;
  let code = E.IMAGE_INVALID;
  if (status === 413) code = E.IMAGE_TOO_LARGE;
  return pipelineErrorFromStatus(req, status, { error: "Image validation failed" }, code);
}

async function tryLoadIdentificationCache(
  supabase: SupabaseClient,
  fp: string,
): Promise<Record<string, unknown> | null> {
  const { data, error } = await supabase
    .from("scan_identification_cache")
    .select("payload, created_at, schema_version")
    .eq("fingerprint", fp)
    .maybeSingle();

  if (error) {
    console.warn("scan_identification_cache lookup:", error.message);
    return null;
  }
  if (!data) return null;
  if (Number(data.schema_version) !== IDENT_CACHE_SCHEMA_VERSION) {
    console.log("scan_identification_cache: schema_version mismatch, ignoring row");
    return null;
  }
  const created = new Date(String(data.created_at)).getTime();
  if (!Number.isFinite(created) || Date.now() - created > IDENT_CACHE_TTL_MS) {
    console.log("scan_identification_cache: stale row (>48h), ignoring");
    return null;
  }
  const raw = data.payload;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const merged = mergeIdentificationFromCache(raw as Record<string, unknown>);
  if (!isIdentificationPayloadUsable(merged)) return null;
  console.log("scan_identification_cache: HIT");
  return merged;
}

async function upsertIdentificationCache(
  supabase: SupabaseClient,
  fp: string,
  ai: Record<string, unknown>,
): Promise<void> {
  const payload = pickIdentificationPayload(ai);
  if (!isIdentificationPayloadUsable(payload)) return;
  const { error } = await supabase.from("scan_identification_cache").upsert(
    {
      fingerprint: fp,
      payload,
      schema_version: IDENT_CACHE_SCHEMA_VERSION,
      created_at: new Date().toISOString(),
    },
    { onConflict: "fingerprint" },
  );
  if (error) console.warn("scan_identification_cache upsert:", error.message);
  else console.log("scan_identification_cache upsert ok");
}

interface ItemFingerprintCacheRow {
  fingerprint_id: string;
  brand: string;
  item_type: string | null;
  colour: string | null;
  condition: string | null;
  average_price: number | null;
  scan_count: number;
  cached_result: Record<string, unknown>;
  cached_result_schema_version: number;
  product_name?: string | null;
  optimised_query?: string | null;
  google_vision_confidence?: number | null;
  metadata?: Record<string, unknown> | null;
}

function isFingerprintCachedResultUsable(row: {
  cached_result: unknown;
  cached_result_schema_version: unknown;
}): row is ItemFingerprintCacheRow {
  if (Number(row.cached_result_schema_version) !== FINGERPRINT_RESULT_CACHE_SCHEMA_VERSION) {
    return false;
  }
  const raw = row.cached_result;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const cached = raw as Record<string, unknown>;
  const ai = cached.ai;
  if (!ai || typeof ai !== "object" || Array.isArray(ai)) return false;
  return typeof cached.m_score === "number" || cached.comparables != null || cached.margin != null;
}

function pickFingerprintCachedResult(full: Record<string, unknown>): Record<string, unknown> {
  const {
    scanId: _scanId,
    share_token: _shareToken,
    scanPersist: _scanPersist,
    sold_comp_previews: _soldCompPreviews,
    scraped_at: _scrapedAt,
    pipeline_report: _pipelineReport,
    pipeline_primary_code: _pipelinePrimaryCode,
    pipeline_issue_category: _pipelineIssueCategory,
    ...rest
  } = full;
  return rest;
}

async function tryLoadItemFingerprintCache(
  supabase: SupabaseClient,
  opts: { embeddingHash?: string | null; fingerprintId?: string | null },
): Promise<ItemFingerprintCacheRow | null> {
  const selectCols =
    "fingerprint_id, brand, item_type, colour, condition, average_price, scan_count, cached_result, cached_result_schema_version, product_name, optimised_query, google_vision_confidence, metadata";

  if (opts.embeddingHash) {
    const { data, error } = await supabase
      .from("item_fingerprints")
      .select(selectCols)
      .eq("embedding_hash", opts.embeddingHash)
      .not("cached_result", "is", null)
      .maybeSingle();
    if (error) {
      console.warn("item_fingerprints lookup (embedding_hash):", error.message);
    } else if (data && isFingerprintCachedResultUsable(data)) {
      return data as ItemFingerprintCacheRow;
    }
  }

  const fpId = opts.fingerprintId?.trim().toUpperCase() ?? "";
  if (fpId && isValidFingerprintId(fpId)) {
    const { data, error } = await supabase
      .from("item_fingerprints")
      .select(selectCols)
      .eq("fingerprint_id", fpId)
      .not("cached_result", "is", null)
      .maybeSingle();
    if (error) {
      console.warn("item_fingerprints lookup (fingerprint_id):", error.message);
    } else if (data && isFingerprintCachedResultUsable(data)) {
      return data as ItemFingerprintCacheRow;
    }
  }

  return null;
}

async function recordFingerprintCacheHit(
  supabase: SupabaseClient,
  fingerprintId: string,
  currentScanCount: number,
): Promise<void> {
  const { error } = await supabase
    .from("item_fingerprints")
    .update({
      scan_count: Math.max(1, currentScanCount) + 1,
      last_seen: new Date().toISOString(),
    })
    .eq("fingerprint_id", fingerprintId);
  if (error) console.warn("item_fingerprints scan_count update:", error.message);
}

async function saveItemFingerprintResult(
  supabase: SupabaseClient,
  args: {
    fingerprintId: string;
    brandName: string;
    aiResult: Record<string, unknown>;
    embeddingHash: string | null;
    fullResult: Record<string, unknown>;
    averagePrice: number | null;
    productName?: string | null;
    optimisedQuery?: string | null;
    googleVisionConfidence?: number;
  },
): Promise<void> {
  const now = new Date().toISOString();
  const gvConf =
    typeof args.googleVisionConfidence === "number"
      ? args.googleVisionConfidence
      : typeof args.aiResult.google_vision_confidence === "number"
        ? Number(args.aiResult.google_vision_confidence)
        : null;
  const row = {
    fingerprint_id: args.fingerprintId,
    brand: args.brandName,
    item_type: String(args.aiResult.item_type ?? ""),
    colour: String(args.aiResult.colour ?? args.aiResult.color ?? ""),
    condition: String(args.aiResult.condition_grade ?? "GOOD"),
    average_price: args.averagePrice,
    embedding_hash: args.embeddingHash,
    product_name: (args.productName ?? String(args.aiResult.product_name ?? "")) || null,
    optimised_query: args.optimisedQuery ?? null,
    google_vision_confidence: gvConf,
    cached_result: pickFingerprintCachedResult(args.fullResult),
    cached_result_schema_version: FINGERPRINT_RESULT_CACHE_SCHEMA_VERSION,
    last_seen: now,
    metadata: {
      item_type_bucket: args.aiResult.item_type_bucket ?? null,
      sub_brand: args.aiResult.sub_brand ?? null,
      size_label: args.aiResult.size_label ?? null,
      google_vision_confidence: gvConf,
      product_name: args.productName ?? args.aiResult.product_name ?? null,
      optimised_query: args.optimisedQuery ?? null,
      identification_source: args.aiResult.identification_source ?? null,
    },
  };

  const { data: existing, error: selectErr } = await supabase
    .from("item_fingerprints")
    .select("scan_count")
    .eq("fingerprint_id", args.fingerprintId)
    .maybeSingle();

  if (selectErr) {
    console.warn("item_fingerprints select before save:", selectErr.message);
  }

  if (existing) {
    const { error } = await supabase
      .from("item_fingerprints")
      .update(row)
      .eq("fingerprint_id", args.fingerprintId);
    if (error) console.warn("item_fingerprints update:", error.message);
    else console.log("item_fingerprints saved (update)", args.fingerprintId);
    return;
  }

  const { error } = await supabase.from("item_fingerprints").insert({
    ...row,
    scan_count: 1,
    created_at: now,
  });
  if (error) console.warn("item_fingerprints insert:", error.message);
  else console.log("item_fingerprints saved (insert)", args.fingerprintId);
}

async function deliverFingerprintCachedScan(args: {
  req: Request;
  body: Record<string, unknown>;
  jwtUserId: string | null;
  bodyUserId: string | undefined;
  scanId: string;
  primaryB64: string;
  fingerprintId: string;
  cachedResult: Record<string, unknown>;
  streamWanted: boolean;
  adminStreak: SupabaseClient | null;
  streakUserId: string | null;
}): Promise<Response> {
  const {
    req,
    body,
    jwtUserId,
    bodyUserId,
    scanId,
    primaryB64,
    fingerprintId,
    cachedResult,
    streamWanted,
  } = args;

  const cors = corsHeadersForRequest(req);
  const priced = applyPricingFields({ ...(cachedResult.ai as Record<string, unknown>) });
  const aiResult = priced.ai;
  const brandName = priced.brandName;
  const charityFloor = body.charity_floor === true;
  const compareDryRun = body.compare_dry_run === true;
  const imageUrl = cachedResult.imageUrl
    ? String(cachedResult.imageUrl)
    : await uploadToImgbb(primaryB64);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = (
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
    Deno.env.get("SB_KEY") ??
    ""
  ).trim();
  const anonKey = (Deno.env.get("SUPABASE_ANON_KEY") ?? "").trim();
  const authHeader = (req.headers.get("Authorization") ?? req.headers.get("authorization") ?? "").trim();

  let supabase: SupabaseClient;
  if (serviceKey) {
    supabase = createClient(supabaseUrl, serviceKey);
  } else if (authHeader.startsWith("Bearer ") && anonKey) {
    supabase = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
  } else {
    supabase = createClient(supabaseUrl, anonKey);
  }

  const insertUserId = jwtUserId ?? bodyUserId ?? null;
  let scanPersist:
    | { ok: true }
    | { ok: false; skipped: true; reason: string }
    | { ok: false; error: { code: string; message: string } } = {
      ok: false,
      skipped: true,
      reason: "missing_user_id",
    };
  let shareToken: string | null = null;

  let partnerShopIdForRow: string | null = null;
  try {
    partnerShopIdForRow = await validatedPartnerShopIdForInsert(supabase, insertUserId, body, req);
  } catch (e) {
    if (e instanceof Response) throw e;
    throw e;
  }

  const margin = cachedResult.margin as Record<string, unknown> | undefined;
  const mScoreBreakdown = cachedResult.m_score_breakdown as Record<string, unknown> | undefined;
  const flipBreakdown = cachedResult.flip_score_breakdown as Record<string, unknown> | undefined;
  const condRaw = String(aiResult.condition_grade ?? "GOOD").toUpperCase();
  const condGrade = [
    "LIKE_NEW",
    "GOOD",
    "LIGHT_WEAR",
    "FADED",
    "CRACKED_LOGO",
    "STAINS",
    "HEAVY_WEAR",
  ].includes(condRaw)
    ? condRaw
    : "GOOD";
  const buyPriceRaw = body.buy_price;
  const buyPriceNum = typeof buyPriceRaw === "number"
    ? buyPriceRaw
    : typeof buyPriceRaw === "string"
      ? Number(buyPriceRaw)
      : 0;

  if (charityFloor) {
    scanPersist = { ok: false, skipped: true, reason: "charity_floor" };
  } else if (compareDryRun) {
    scanPersist = { ok: false, skipped: true, reason: "compare_dry_run" };
  } else if (insertUserId && supabaseUrl && (serviceKey || anonKey)) {
    const scanRecord: Record<string, unknown> = {
      id: scanId,
      user_id: insertUserId,
      brand_name: brandName,
      brand_confidence: aiResult.brand_confidence ?? 0,
      item_type_bucket: aiResult.item_type_bucket ?? null,
      condition_grade: condGrade,
      trend_score: Math.min(15, Math.max(0, Number(aiResult.trend_score ?? 5) || 5)),
      flip_score: cachedResult.flip_score ?? null,
      flip_score_breakdown: flipBreakdown ?? null,
      m_score: cachedResult.m_score ?? null,
      m_score_breakdown: mScoreBreakdown ?? null,
      buy_price_gbp: buyPriceNum || null,
      expected_resale_gbp: cachedResult.resale_price ?? margin?.resale_gbp ?? null,
      resale_adj_gbp: cachedResult.resale_price ?? margin?.resale_gbp ?? null,
      net_gbp: margin?.net_profit_gbp ?? null,
      profit_gbp: margin?.net_profit_gbp ?? null,
      roi: margin?.roi_percent ?? null,
      mode: String(body.mode ?? "standard").toUpperCase(),
      platform: "web",
      decision: cachedResult.decision ?? null,
      image_url: imageUrl || null,
      fingerprint: fingerprintId,
    };
    if (partnerShopIdForRow) scanRecord.partner_shop_id = partnerShopIdForRow;

    const { data: insertedScan, error: scanErr } = await supabase
      .from("scans")
      .insert(scanRecord as never)
      .select("id")
      .maybeSingle();

    if (scanErr) {
      scanPersist = {
        ok: false,
        error: { code: String(scanErr.code ?? "unknown"), message: String(scanErr.message ?? "insert failed") },
      };
    } else {
      scanPersist = { ok: true };
      const { data: tokenRow } = await supabase
        .from("scans")
        .select("share_token")
        .eq("id", scanId)
        .maybeSingle();
      const tok = (tokenRow as { share_token?: string } | null)?.share_token;
      if (tok && typeof tok === "string") shareToken = tok;
    }
  }

  const pipeline_report = buildCompletePipelineReport({
    aiResult,
    brandName,
    insufficientSoldData: cachedResult.insufficient_sold_data === true,
    ebayLiveCompCount: Number(cachedResult.ebay_sold_comp_count ?? 0),
    ebayScrapeRejected: false,
    vintedScrapeRejected: false,
    depopScrapeRejected: false,
    scrapingBeeConfigured: scrapingBeeKeyDiag().present,
    ebayFindingConfigured: ebayAppIdDiag().present && ebayCertIdDiag().present,
    scanPersist,
    identificationFromCache: true,
    visionSkipped: true,
  });
  pipeline_report.stages.ebay_scrape = { status: "skipped", code: "fingerprint_cache" };

  const soldCompPreviews = Array.isArray(cachedResult.sold_comp_previews)
    ? (cachedResult.sold_comp_previews as Record<string, unknown>[]).map((p, i) => ({
      ...p,
      id: `edge-preview-${scanId.slice(0, 8)}-${i}`,
      scan_id: scanId,
    }))
    : [];

  const full: Record<string, unknown> = {
    ...cachedResult,
    ai: aiResult,
    scanId,
    imageUrl,
    fingerprint: fingerprintId,
    share_token: shareToken,
    scanPersist,
    sold_comp_previews: soldCompPreviews,
    scraped_at: new Date().toISOString(),
    pipeline_report,
    pipeline_primary_code: pipeline_report.primary_code,
    pipeline_issue_category: pipeline_report.issue_category,
    fingerprint_from_cache: true,
    identification_from_cache: true,
    whitelist_stats: await readItemWhitelist(
      supabase,
      brandName,
      String(aiResult.item_type ?? ""),
    ),
  };

  if (streamWanted) {
    const streamHeaders = {
      ...cors,
      "Content-Type": "application/x-ndjson",
    };
    const enc = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        const push = (obj: unknown) => {
          controller.enqueue(enc.encode(`${JSON.stringify(obj)}\n`));
        };
        push({
          event: "analysis",
          data: {
            ai: aiResult,
            imageUrl,
            searchQuery: cachedResult.searchQuery ?? "",
            scanId,
            fingerprint: fingerprintId,
            fingerprint_from_cache: true,
            identification_from_cache: true,
          },
        });
        push({ event: "complete", data: full });
        controller.close();
      },
    });
    return new Response(stream, { status: 200, headers: streamHeaders });
  }

  return new Response(JSON.stringify(full), {
    status: 200,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

// ── Main handler ──────────────────────────────────────────────────────────────

serve(withRequestLog("analyse-item", async (req, log: RequestLogHandle) => {
  if (req.method === "OPTIONS") {
    return browserPreflightResponse(req);
  }

  let adminStreak: SupabaseClient | null = null;
  let streakUserId: string | null = null;

  try {
    let rawBody: Record<string, unknown>;
    try {
      rawBody = (await req.json()) as Record<string, unknown>;
    } catch {
      console.warn("Invalid JSON body");
      return pipelineJsonError(req, E.INVALID_BODY, "Invalid JSON body", 400);
    }

    const body = pickBody(rawBody, ANALYSE_ITEM_BODY_KEYS);

    if (body.images !== undefined && !Array.isArray(body.images)) {
      return jsonResponse(req, { error: "images must be an array" }, 400);
    }
    if (body.user_id !== undefined && typeof body.user_id !== "string") {
      return jsonResponse(req, { error: "user_id must be a string" }, 400);
    }
    if (body.mode !== undefined && typeof body.mode !== "string") {
      return jsonResponse(req, { error: "mode must be a string" }, 400);
    }
    if (body.buy_price !== undefined && body.buy_price !== null) {
      const bp = body.buy_price;
      if (typeof bp !== "number" && typeof bp !== "string") {
        return jsonResponse(req, { error: "buy_price must be a number" }, 400);
      }
    }
    if (body.stream !== undefined && typeof body.stream !== "boolean" && typeof body.stream !== "string") {
      return jsonResponse(req, { error: "stream must be a boolean" }, 400);
    }
    const partnerRaw = body.partner_shop_id ?? body.partnerShopId;
    if (
      partnerRaw !== undefined && partnerRaw !== null && String(partnerRaw).trim() !== "" &&
      typeof partnerRaw !== "string"
    ) {
      return jsonResponse(req, { error: "partner_shop_id must be a string UUID" }, 400);
    }

    const validatedImages: ValidatedScanImage[] = [];
    const rawImages = body.images;
    if (Array.isArray(rawImages) && rawImages.length > 0) {
      const capped = rawImages.slice(0, 3);
      for (let i = 0; i < capped.length; i++) {
        const item = capped[i];
        if (!item || typeof item !== "object" || Array.isArray(item)) {
          return jsonResponse(req, { error: `images[${i}] must be an object` }, 400);
        }
        const rec = item as Record<string, unknown>;
        const b64 = rec.base64 ?? rec.image_base64;
        const mime = rec.mime ?? rec.mimeType ?? rec.image_type;
        if (typeof b64 !== "string" || !b64.trim()) {
          return jsonResponse(req, { error: `images[${i}] missing base64` }, 400);
        }
        const validatedOne = validateScanImageInput(req, b64, typeof mime === "string" ? mime : undefined);
        if (validatedOne instanceof Response) return imageValidationFailure(req, validatedOne);
        validatedImages.push(validatedOne);
      }
    }

    if (validatedImages.length === 0) {
      const imageRaw = body.imageBase64 ?? body.image_base64;
      if (typeof imageRaw !== "string" || !imageRaw.trim()) {
        return pipelineJsonError(req, E.NO_IMAGE, "No image provided", 400, {
          image: { status: "failed", code: E.NO_IMAGE },
        });
      }
      const mimeField = body.mimeType ?? body.image_type;
      if (mimeField !== undefined && typeof mimeField !== "string") {
        return jsonResponse(req, { error: "mimeType must be a string" }, 400);
      }
      const validatedOne = validateScanImageInput(req, imageRaw, mimeField as string | undefined);
      if (validatedOne instanceof Response) return imageValidationFailure(req, validatedOne);
      validatedImages.push(validatedOne);
    }

    const primaryB64 = validatedImages[0]!.cleanBase64;

    const compareIdentifyOnly = body.compare_identify_only === true;
    const compareDryRun = body.compare_dry_run === true;
    const charityFloor = body.charity_floor === true;
    const comparePipelineMode =
      typeof body.compare_pipeline_mode === "string" ? body.compare_pipeline_mode.trim() : "";

    if (compareIdentifyOnly || compareDryRun) {
      if (!isServiceRoleRequest(req)) {
        return jsonResponse(req, { error: "Compare endpoints require service role bearer token" }, 403);
      }
    }

    if (compareIdentifyOnly) {
      const anthropicRes = await fetchClaudeVisionBatch(validatedImages);
      if (!anthropicRes.ok) {
        const errText = await anthropicRes.text();
        return jsonResponse(req, {
          error: "AI analysis failed",
          detail: errText.slice(0, 300),
          status: anthropicRes.status,
        }, 500);
      }
      const anthropicData = await anthropicRes.json();
      const rawText = anthropicData?.content?.[0]?.text ?? "";
      let aiResult: Record<string, unknown>;
      try {
        aiResult = parseAiJsonObject(rawText);
      } catch {
        return jsonResponse(req, { error: "Failed to parse AI response" }, 500);
      }
      const priced = applyPricingFields(aiResult);
      return jsonResponse(req, {
        compare_identify_only: true,
        ai: priced.ai,
        brandName: priced.brandName,
        brand_guess: priced.pricing.brandGuess,
        product_line: priced.pricing.productLine,
        brand_needs_check: priced.pricing.brandNeedsCheck,
        claudeSearchQuery: priced.pricing.query,
      });
    }

    const supabaseUrlEarly = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonEarly = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const networkUserId = await getUserIdFromJwt(supabaseUrlEarly, supabaseAnonEarly, req);
    const serviceKeyForRate = (
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
      Deno.env.get("SB_KEY") ??
      ""
    ).trim();
    const serviceRolePresent = Boolean(serviceKeyForRate);
    // Always resolve JWT `sub` when getUser() flakes (common with service role + edge runtime).
    // Never gate this on serviceRolePresent — that path dropped decodeJwtSub and left insertUserId null.
    const jwtUserId = networkUserId ?? decodeJwtSub(req);
    const bodyUserId =
      typeof body.user_id === "string" && body.user_id.trim() ? body.user_id.trim() : undefined;
    if (jwtUserId && bodyUserId && jwtUserId !== bodyUserId) {
      console.warn("body.user_id ignored — does not match JWT subject", { jwtUserId });
    }

    const authHeaderEarly = (req.headers.get("Authorization") ?? req.headers.get("authorization") ?? "").trim();
    console.log("Auth for scans persist:", {
      jwtUserId: jwtUserId ? jwtUserId.slice(0, 8) : null,
      bodyUserId: bodyUserId ? bodyUserId.slice(0, 8) : null,
      hasBearer: authHeaderEarly.startsWith("Bearer "),
      serviceRolePresent,
    });

    const rateLimitUserId = jwtUserId;
    if (serviceKeyForRate && supabaseUrlEarly && rateLimitUserId && !compareDryRun) {
      const adminRate = createClient(supabaseUrlEarly, serviceKeyForRate, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const rateResp = await enforceUserRateLimit({
        admin: adminRate,
        userId: rateLimitUserId,
        functionSlug: RATE_LIMIT_SLUG_ANALYSE_ITEM,
        req,
      });
      if (rateResp) {
        if (rateResp.status === 429) {
          return pipelineJsonError(req, E.RATE_LIMIT, "Rate limit exceeded", 429, {
            rate_limit: { status: "failed", code: E.RATE_LIMIT },
          });
        }
        if (rateResp.status === 503) {
          return pipelineJsonError(req, E.RATE_LIMIT_CHECK, "Rate limit check failed", 503, {
            rate_limit: { status: "failed", code: E.RATE_LIMIT_CHECK },
          });
        }
        return rateResp;
      }
    } else if (!serviceKeyForRate && rateLimitUserId) {
      console.warn(
        "[rateLimit] service role key missing — skipping RPM enforcement for analyse-item (set secret in production).",
      );
    }

    if (serviceKeyForRate && supabaseUrlEarly) {
      adminStreak = createClient(supabaseUrlEarly, serviceKeyForRate, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
    }
    streakUserId = rateLimitUserId ?? jwtUserId ?? null;
    log.setUser(streakUserId);

    const scanId = crypto.randomUUID();
    const streamRaw = body.stream;
    let streamWanted =
      streamRaw === true || (typeof streamRaw === "string" && streamRaw.toLowerCase() === "true");
    if (compareDryRun) streamWanted = false;

    let scanFingerprint: string | null = null;
    try {
      scanFingerprint = await fingerprintFromMultipleScanBase64(
        validatedImages.map((v) => v.cleanBase64),
      );
    } catch (e) {
      console.warn(
        "fingerprintFromMultipleScanBase64 failed, identification cache disabled:",
        e instanceof Error ? e.message : "unknown",
      );
    }

    const serviceKeyForCache = (
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
      Deno.env.get("SB_KEY") ??
      ""
    ).trim();
    const supabaseUrlForCache = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseCache =
      serviceKeyForCache && supabaseUrlForCache
        ? createClient(supabaseUrlForCache, serviceKeyForCache)
        : null;

    const bodyFingerprintRaw = body.fingerprint_id ?? body.fingerprint;
    const bodyFingerprintId =
      typeof bodyFingerprintRaw === "string" && bodyFingerprintRaw.trim()
        ? bodyFingerprintRaw.trim().toUpperCase()
        : null;

    if (!compareDryRun && supabaseCache && (scanFingerprint || bodyFingerprintId)) {
      const fingerprintCacheRow = await tryLoadItemFingerprintCache(supabaseCache, {
        embeddingHash: scanFingerprint,
        fingerprintId: bodyFingerprintId,
      });
      if (fingerprintCacheRow) {
        console.log(
          `[Fingerprint] Cache hit — ${fingerprintCacheRow.fingerprint_id}, returning cached result`,
        );
        await recordFingerprintCacheHit(
          supabaseCache,
          fingerprintCacheRow.fingerprint_id,
          fingerprintCacheRow.scan_count,
        );
        return await deliverFingerprintCachedScan({
          req,
          body,
          jwtUserId,
          bodyUserId,
          scanId,
          primaryB64,
          fingerprintId: fingerprintCacheRow.fingerprint_id,
          cachedResult: fingerprintCacheRow.cached_result,
          streamWanted,
          adminStreak,
          streakUserId,
        });
      }
    }

    let identificationFromCache = false;
    let cachedIdentification: Record<string, unknown> | null = null;
    if (supabaseCache && scanFingerprint) {
      cachedIdentification = await tryLoadIdentificationCache(supabaseCache, scanFingerprint);
      identificationFromCache = cachedIdentification !== null;
    }

    console.log(
      "Vision path — model:",
      VISION_MODEL,
      "stream:",
      streamWanted,
      "identification_from_cache:",
      identificationFromCache,
    );

    let imageUrl = "";
    let aiResult: Record<string, unknown> = {};

    if (identificationFromCache && cachedIdentification) {
      imageUrl = await uploadToImgbb(primaryB64);
      aiResult = { ...cachedIdentification };
      console.log("Skipped Anthropic vision — using scan_identification_cache");
    } else {
      const [imgUrl, anthropicRes] = await Promise.all([
        uploadToImgbb(primaryB64),
        fetchClaudeVisionBatch(validatedImages),
      ]);
      imageUrl = imgUrl;

      console.log("Anthropic response status:", anthropicRes.status);

      if (!anthropicRes.ok) {
        const errText = await anthropicRes.text();
        console.error("Anthropic error:", anthropicRes.status, "body_len", errText.length);
        await recordScanFailureStreak(adminStreak, streakUserId);
        return pipelineJsonError(req, E.ANTHROPIC, "AI analysis failed", 500, {
          vision: { status: "failed", code: E.ANTHROPIC, detail: String(anthropicRes.status) },
        });
      }

      const anthropicData = await anthropicRes.json();
      const rawText = anthropicData?.content?.[0]?.text ?? "";

      try {
        aiResult = parseAiJsonObject(rawText);
      } catch (e) {
        console.error("Failed to parse AI JSON:", e instanceof Error ? e.message : "parse error");
        await recordScanFailureStreak(adminStreak, streakUserId);
        return pipelineJsonError(req, E.AI_PARSE, "Failed to parse AI response", 500, {
          vision: { status: "failed", code: E.AI_PARSE },
        });
      }
    }

    const priced = applyPricingFields(aiResult);
    aiResult = priced.ai;
    const brandName = priced.brandName;
    const fingerprintBrand = priced.pricing.brandGuess || brandName;
    console.log(
      "Resolved brand_name:",
      brandName,
      "needs_check:",
      priced.pricing.brandNeedsCheck,
      "query:",
      priced.pricing.query,
    );

    const claudeSearchQuery = priced.pricing.query;
    const detectedBrand = priced.pricing.brand || priced.pricing.brandGuess;
    const queryRefinement = await refineSearchQueryWithGoogleVision(
      primaryB64,
      validatedImages[0]!.mimeType,
      detectedBrand,
      claudeSearchQuery,
    );
    const searchQuery = queryRefinement.searchQuery;
    const productName = queryRefinement.productName;
    const googleVisionConfidence = queryRefinement.googleVisionConfidence;
    const queryRefinedByGoogleVision = queryRefinement.queryRefinedByGoogleVision;
    const optimisedQuery = queryRefinement.queryRefinedByGoogleVision
      ? searchQuery
      : claudeSearchQuery;

    const itemFingerprintId = itemFingerprintFromAi(aiResult, fingerprintBrand);

    if (supabaseCache && scanFingerprint && !compareDryRun) {
      await upsertIdentificationCache(supabaseCache, scanFingerprint, aiResult);
    }

    const finishArgs: FinishScanArgs = {
      req,
      body,
      jwtUserId,
      bodyUserId,
      aiResult,
      brandName,
      searchQuery,
      scanId,
      imageUrl,
      fingerprint: itemFingerprintId,
      imageFingerprint: scanFingerprint,
      identificationFromCache,
      claudeSearchQuery,
      queryRefinedByGoogleVision,
      googleVisionQueryConfidence: googleVisionConfidence,
      googleVisionProductName: productName,
      compareDryRun,
    };

    const cors = corsHeadersForRequest(req);

    if (streamWanted) {
      const streamHeaders = {
        ...cors,
        "Content-Type": "application/x-ndjson",
      };
      const enc = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          const push = (obj: unknown) => {
            controller.enqueue(enc.encode(`${JSON.stringify(obj)}\n`));
          };
          try {
            push({
              event: "analysis",
              data: {
                ai: aiResult,
                imageUrl,
                searchQuery,
                scanId,
                fingerprint: itemFingerprintId,
                identification_from_cache: identificationFromCache,
                google_vision_used: queryRefinedByGoogleVision,
                google_vision_confidence: googleVisionConfidence,
                product_name: productName,
                optimised_query: optimisedQuery || searchQuery,
              },
            });
            const full = await finishScanAfterVision(finishArgs);
            if (supabaseCache && !compareDryRun && !charityFloor) {
              const avgPrice =
                typeof full.comparables_average_price === "number"
                  ? full.comparables_average_price
                  : typeof full.resale_price === "number"
                    ? full.resale_price
                    : typeof full.ebay_average_sold_price === "number"
                      ? full.ebay_average_sold_price
                      : null;
              await saveItemFingerprintResult(supabaseCache, {
                fingerprintId: itemFingerprintId,
                brandName: fingerprintBrand,
                aiResult,
                embeddingHash: scanFingerprint,
                fullResult: full,
                averagePrice: avgPrice,
                productName,
                optimisedQuery: optimisedQuery || searchQuery,
                googleVisionConfidence,
              });
            }
            push({
              event: "complete",
              data: { ...full, identification_from_cache: identificationFromCache },
            });
          } catch (e) {
            if (e instanceof Response) {
              console.error("stream scan error: HTTP", e.status);
              let safeMessage = `Request failed (${e.status})`;
              let errorCode = e.status >= 500 ? E.INTERNAL : E.VALIDATION;
              let pipeline_report = buildFailedReport(errorCode);
              try {
                const parsed = JSON.parse(await e.text()) as {
                  error?: string;
                  message?: string;
                  error_code?: string;
                  pipeline_report?: typeof pipeline_report;
                };
                safeMessage = parsed.message ?? parsed.error ?? safeMessage;
                if (parsed.error_code) errorCode = parsed.error_code;
                if (parsed.pipeline_report) pipeline_report = parsed.pipeline_report;
              } catch {
                /* ignore */
              }
              push({
                event: "error",
                message: safeMessage,
                status: e.status,
                error_code: errorCode,
                pipeline_report,
              });
              if (e.status >= 500) await recordScanFailureStreak(adminStreak, streakUserId);
            } else {
              console.error("stream scan error:", e instanceof Error ? e.message : "unknown");
              const pipeline_report = buildFailedReport(E.STREAM);
              push({
                event: "error",
                message: pipeline_report.user_message,
                error_code: E.STREAM,
                pipeline_report,
              });
              await recordScanFailureStreak(adminStreak, streakUserId);
            }
          } finally {
            controller.close();
          }
        },
      });
      return new Response(stream, { status: 200, headers: streamHeaders });
    }

    const full = await finishScanAfterVision(finishArgs);
    if (supabaseCache && !compareDryRun && !charityFloor) {
      const avgPrice =
        typeof full.comparables_average_price === "number"
          ? full.comparables_average_price
          : typeof full.resale_price === "number"
            ? full.resale_price
            : typeof full.ebay_average_sold_price === "number"
              ? full.ebay_average_sold_price
              : null;
      await saveItemFingerprintResult(supabaseCache, {
        fingerprintId: itemFingerprintId,
        brandName: fingerprintBrand,
        aiResult,
        embeddingHash: scanFingerprint,
        fullResult: full,
        averagePrice: avgPrice,
        productName,
        optimisedQuery: optimisedQuery || searchQuery,
        googleVisionConfidence,
      });
    }
    return new Response(
      JSON.stringify({
        ...full,
        identification_from_cache: identificationFromCache,
        google_vision_used: queryRefinedByGoogleVision,
        google_vision_confidence: googleVisionConfidence,
        product_name: productName,
        optimised_query: optimisedQuery || searchQuery,
        ...(compareDryRun
          ? { compare: true, compare_pipeline_mode: comparePipelineMode || "3", compare_dry_run: true }
          : {}),
      }),
      { status: 200, headers: { ...cors, "Content-Type": "application/json" } },
    );
  } catch (err) {
    if (err instanceof Response) {
      if (err.status >= 500) await recordScanFailureStreak(adminStreak, streakUserId);
      return err;
    }
    console.error("Edge function unhandled error:", err instanceof Error ? err.message : "unknown");
    await recordScanFailureStreak(adminStreak, streakUserId);
    return pipelineJsonError(req, E.INTERNAL, "Internal server error", 500);
  }
}));
