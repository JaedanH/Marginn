/**
 * Test Scanner 1 — alternative to analyse-item. Does not replace it.
 *
 * Secrets: ANTHROPIC_API_KEY, EBAY_CLIENT_ID + EBAY_CLIENT_SECRET
 * (EBAY_APP_ID / EBAY_CERT_ID accepted), SUPABASE_URL, SUPABASE_ANON_KEY,
 * SUPABASE_SERVICE_ROLE_KEY. Optional GOOGLE_VISION_API_KEY for OCR and logos.
 * Optional TEST_SCANNER_MODEL (default claude-haiku-5-5) and
 * TEST_SCANNER_SECOND_PASS_MODEL (default claude-sonnet-5-5).
 *
 * No marketplace HTML scraping. Prices come from the official eBay Browse API
 * (EBAY_GB) and Marginn item_whitelist aggregates.
 * Shared helpers live in ./_shared so a standalone MCP deploy can resolve them.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { browserPreflightResponse, corsHeadersForRequest, jsonResponse } from "./_shared/cors.ts";
import { pickBody } from "./_shared/sanitizeBody.ts";
import { validateScanImageInput, type ValidatedScanImage } from "./_shared/imageValidation.ts";
import { enforceUserRateLimit, RATE_LIMIT_SLUG_ANALYSE_ITEM } from "./_shared/rateLimit.ts";
import { withRequestLog, type RequestLogHandle } from "./_shared/requestLog.ts";
import { recordScanFailureStreak } from "./_shared/scanFailureStreak.ts";
import { fingerprintFromMultipleScanBase64 } from "./_shared/identificationCache.ts";
import { buildPricingSearch, readConfidence } from "./_shared/brandSearchQuery.ts";
import { calculateFlipScore } from "./_shared/flipScore.ts";
import { calculateMScore, mScoreTierFromBrandRow } from "./_shared/calculateMScore.ts";
import {
  applyRefineBrand,
  brandFromOcrText,
  canonicalBrand,
  mergeBrandEvidence,
  shouldRefineBrand,
  type BrandCatalogueRow,
} from "./brandNormalise.ts";
import { fastFingerprintId } from "./fingerprint.ts";
import {
  IDENTIFY_PROMPT,
  IDENTIFY_SCHEMA,
  expandIdentifyKeys,
  identifyHasItemType,
  parseIdentifyJson,
  readModelText,
} from "./identifySchema.ts";
import { readIdentifyStream, toolInputFromMessage } from "./identifyStream.ts";
import { normalisePhash } from "./phash.ts";
import {
  buildMargin,
  listingDecision,
  MIN_EBAY_COMPS_FOR_DISPLAY,
  relevantBrowsePrices,
  resolveFastResale,
  whitelistPriceBand,
  type WhitelistRow,
} from "./pricingMath.ts";
import { buildFastSearchQuery, computeItemBucket, correctItemType, itemTypeFromText, normaliseCondition, normaliseItemBucket, stripPlaceholderQuery } from "./query.ts";
import { scanQuotaBlock } from "./quota.ts";
import { thinkingCannotBeDisabled, thinkingParamForModel } from "./thinkingPolicy.ts";
import { buildIdentifyRequest } from "./identifyRequest.ts";
import { settleBackground } from "./backgroundTask.ts";
import { bearerToken, prewarmJwks, verifyJwtLocally } from "./jwtLocal.ts";
import { downscaleScanImage } from "./imagePrep.ts";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
/** Confirmed Claude API id for Haiku 5.5 (Active Latest as of Dec 2026). */
const DEFAULT_TEST_SCANNER_MODEL = "claude-haiku-5-5";
/** Confirmed Claude API id for the gated accuracy pass. */
const DEFAULT_SECOND_PASS_MODEL = "claude-sonnet-5-5";
const SCANNER_ID = "test-scanner-1";
const CACHE_TABLE = "scan_test1_cache";

function testScannerModel(): string {
  return env("TEST_SCANNER_MODEL") || DEFAULT_TEST_SCANNER_MODEL;
}

function testScannerSecondPassModel(): string {
  return env("TEST_SCANNER_SECOND_PASS_MODEL") || DEFAULT_SECOND_PASS_MODEL;
}

function testScannerHedgeModel(): string {
  return env("TEST_SCANNER_HEDGE_MODEL");
}
const IDENTIFY_TIMEOUT_MS = 2200;
const SECOND_PASS_TIMEOUT_MS = 4000;
const SERVER_MAX_LONG_EDGE = 768;
const IDENTIFY_LONG_EDGE = 512;
const RETRY_LONG_EDGE = 512;
const VISION_OCR_TIMEOUT_MS = 1800;
const EBAY_TIMEOUT_MS = 2200;
const BODY_KEYS = [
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
  "bypass_cache",
  "dry_run",
  "perceptual_hash",
  "charity_floor",
] as const;

declare const EdgeRuntime: { waitUntil?: (promise: Promise<unknown>) => void } | undefined;

type Listing = {
  title: string;
  price: number;
  image_url: string;
  listing_url: string;
  days_ago: number | null;
  relevance_score: number;
  condition?: string;
};

let cacheTableWarningLogged = false;
let ebayToken: { value: string; expiresAtMs: number } | null = null;
let brandCache: { rows: BrandCatalogueRow[]; loadedAt: number } | null = null;
let adminClient: SupabaseClient | null = null;
let authClient: SupabaseClient | null = null;

function getAdmin(): SupabaseClient | null {
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY") || env("SB_KEY");
  const supabaseUrl = env("SUPABASE_URL");
  if (!serviceKey || !supabaseUrl) return null;
  if (!adminClient) {
    adminClient = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return adminClient;
}

function getAuthClient(): SupabaseClient | null {
  const supabaseUrl = env("SUPABASE_URL");
  const anon = env("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anon) return null;
  if (!authClient) {
    authClient = createClient(supabaseUrl, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return authClient;
}

function env(name: string): string {
  return (Deno.env.get(name) ?? "").trim().replace(/^["']|["']$/g, "");
}

function anthropicKey(): string {
  const key = env("ANTHROPIC_API_KEY");
  if (!key) throw new Error("ANTHROPIC_API_KEY missing");
  return key;
}

function ebayClient(): { id: string; secret: string } {
  return {
    id: env("EBAY_CLIENT_ID") || env("EBAY_APP_ID"),
    secret: env("EBAY_CLIENT_SECRET") || env("EBAY_CERT_ID"),
  };
}

function schedule(task: PromiseLike<unknown> | unknown) {
  const wrapped = settleBackground(task).catch((err) => {
    console.warn("test-scanner-1 background:", err instanceof Error ? err.message : "unknown");
  });
  try {
    if (typeof EdgeRuntime !== "undefined" && EdgeRuntime?.waitUntil) {
      EdgeRuntime.waitUntil(wrapped);
      return;
    }
  } catch {
    /* local runtime */
  }
  void wrapped;
}

async function sha256Hex(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function decodeJwtSub(req: Request): string | null {
  const auth = req.headers.get("Authorization") ?? req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const payloadB64 = parts[1]!.replace(/-/g, "+").replace(/_/g, "/");
    const pad = payloadB64.length % 4;
    const padded = pad ? payloadB64 + "=".repeat(4 - pad) : payloadB64;
    const payload = JSON.parse(atob(padded)) as { sub?: unknown; exp?: unknown };
    if (typeof payload.exp === "number" && payload.exp * 1000 < Date.now()) return null;
    return typeof payload.sub === "string" && payload.sub ? payload.sub : null;
  } catch {
    return null;
  }
}

async function getUserId(req: Request): Promise<string | null> {
  const token = bearerToken(req);
  if (!token) return null;
  const local = await verifyJwtLocally(token, env("SUPABASE_URL"));
  if (local) return local;

  const client = getAuthClient();
  if (client) {
    try {
      const claimsApi = client.auth as unknown as {
        getClaims?: (jwt?: string) => Promise<{ data?: { claims?: { sub?: string } } | null; error?: unknown }>;
      };
      if (typeof claimsApi.getClaims === "function") {
        const { data, error } = await claimsApi.getClaims(token);
        const sub = data?.claims?.sub;
        if (!error && typeof sub === "string" && sub) return sub;
      }
    } catch {
      /* fall through to the network user lookup */
    }
    try {
      const { data } = await client.auth.getUser(token);
      if (data.user?.id) return data.user.id;
    } catch {
      /* fall through */
    }
  }
  return decodeJwtSub(req);
}

function thinkingForModel(model: string, errorText = ""): { type: string } | undefined {
  return thinkingParamForModel(model, errorText);
}

function thinkingCannotRetry(errorText: string): boolean {
  return thinkingCannotBeDisabled(errorText);
}

async function callIdentifyModelOmittingThinking(
  images: ValidatedScanImage[],
  model: string,
  timeoutMs: number,
  extraText: string,
): Promise<Record<string, unknown>> {
  const content: Array<Record<string, unknown>> = images.map((img) => ({
    type: "image",
    source: { type: "base64", media_type: img.mimeType, data: img.cleanBase64 },
  }));
  content.push({
    type: "text",
    text: extraText ? `OCR text already read from the photo:\n${extraText}` : "Identify this item.",
  });
  const res = await fetch(ANTHROPIC_URL, {
    method: "POST",
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      "x-api-key": anthropicKey(),
      "anthropic-version": "2026-10-21",
      "content-type": "application/json",
    },
    body: JSON.stringify(buildIdentifyRequest({ model, content, stream: false })),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`identify omit-thinking ${res.status} ${detail.slice(0, 180)}`);
  }
  const payload = await res.json() as { stop_reason?: string };
  if (payload.stop_reason === "max_tokens") throw new Error("identify incomplete");
  const input = toolInputFromMessage(payload);
  if (input) return expandIdentifyKeys(input);
  const text = readModelText(payload);
  if (!text) throw new Error("identify empty");
  return expandIdentifyKeys(parseIdentifyJson(text));
}

function withThinking(body: Record<string, unknown>, model: string, errorText = ""): Record<string, unknown> {
  const thinking = thinkingForModel(model, errorText);
  if (!thinking) {
    const { thinking: _ignored, ...rest } = body;
    return rest;
  }
  return { ...body, thinking };
}

function partialIdentification(): Record<string, unknown> {
  return {
    brand_name: "Unknown",
    brand_confidence: 0,
    item_type: "item",
    product_line: "",
    colour: "",
    material: "",
    gender: "",
    size_label: "",
    condition_grade: "GOOD",
    style: "",
    category: "",
    era: "",
    sub_brand: "",
    search_query: "resale item",
    visible_text: "",
    item_type_bucket: "MED",
    trend_score: 5,
  };
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timeout`)), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function loadBrands(admin: SupabaseClient | null): Promise<BrandCatalogueRow[]> {
  if (brandCache && Date.now() - brandCache.loadedAt < 10 * 60_000) return brandCache.rows;
  if (!admin) return brandCache?.rows ?? [];
  const { data, error } = await admin.from("brands").select("brand_name").limit(2000);
  if (error) {
    console.warn("brands catalogue:", error.message);
    return brandCache?.rows ?? [];
  }
  const rows = (data ?? [])
    .map((row) => ({ brand_name: String((row as { brand_name?: string }).brand_name ?? "") }))
    .filter((row) => row.brand_name);
  brandCache = { rows, loadedAt: Date.now() };
  return rows;
}

async function googleOcrCues(image: ValidatedScanImage): Promise<{
  text: string;
  logoBrand: string;
  logoConfidence: number;
}> {
  const key = env("GOOGLE_VISION_API_KEY");
  if (!key) return { text: "", logoBrand: "", logoConfidence: 0 };
  const res = await fetch(`https://vision.googleapis.com/v1/images:annotate?key=${key}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(VISION_OCR_TIMEOUT_MS),
    body: JSON.stringify({
      requests: [{
        image: { content: image.cleanBase64 },
        features: [
          { type: "TEXT_DETECTION", maxResults: 1 },
          { type: "LOGO_DETECTION", maxResults: 5 },
          { type: "LABEL_DETECTION", maxResults: 8 },
        ],
      }],
    }),
  });
  if (!res.ok) return { text: "", logoBrand: "", logoConfidence: 0 };
  const json = await res.json() as {
    responses?: Array<{
      fullTextAnnotation?: { text?: string };
      textAnnotations?: Array<{ description?: string }>;
      logoAnnotations?: Array<{ description?: string; score?: number }>;
      labelAnnotations?: Array<{ description?: string; score?: number }>;
    }>;
  };
  const first = json.responses?.[0];
  const text = first?.fullTextAnnotation?.text ?? first?.textAnnotations?.[0]?.description ?? "";
  const logos = first?.logoAnnotations ?? [];
  const logo = logos[0];
  const logoText = logos.map((entry) => String(entry.description ?? "")).filter(Boolean).join(" ");
  const labels = (first?.labelAnnotations ?? []).map((entry) => String(entry.description ?? "")).filter(Boolean).join(" ");
  return {
    text: [text, logoText, labels].filter(Boolean).join("\n"),
    logoBrand: String(logo?.description ?? ""),
    logoConfidence: typeof logo?.score === "number" ? logo.score : 0,
  };
}

function validIdentify(ai: Record<string, unknown>): boolean {
  return identifyHasItemType(ai);
}

async function identifyWithFallback(
  images: ValidatedScanImage[],
): Promise<{ ai: Record<string, unknown>; fallback: boolean; winner: string; model: string }> {
  const small = await Promise.all(images.map((image) => downscaleScanImage(image, IDENTIFY_LONG_EDGE)));
  const hedgeModel = testScannerHedgeModel();
  const primaryModel = testScannerModel();
  const primary = identifyOnce(small, IDENTIFY_TIMEOUT_MS, primaryModel).then((ai) => ({ ai, winner: "primary", model: primaryModel }));
  // Hedge is off unless TEST_SCANNER_HEDGE_MODEL is set. The delayed primary retry never won and doubled cost.
  const hedge = hedgeModel
    ? identifyOnce(small, IDENTIFY_TIMEOUT_MS, hedgeModel).then((ai) => ({ ai, winner: "hedge", model: hedgeModel }))
    : null;

  try {
    const won = await firstValidIdentify(hedge ? [primary, hedge] : [primary]);
    console.log(JSON.stringify({ scanner: SCANNER_ID, event: "identify_winner", winner: won.winner, model: won.model }));
    return { ai: won.ai, fallback: false, winner: won.winner, model: won.model };
  } catch (err) {
    console.warn("identify hedge:", err instanceof Error ? err.message : "unknown");
    const partial = earlyPriceHint;
    if (partial?.itemType) {
      return {
        ai: {
          brand_name: partial.brand || "Unknown",
          brand_confidence: partial.confidence || 0,
          item_type: partial.itemType,
          product_line: "",
          colour: "",
          item_type_bucket: "",
        },
        fallback: true,
        winner: "partial",
        model: primaryModel,
      };
    }
    try {
      const ai = await identifyOnce(small, IDENTIFY_TIMEOUT_MS, primaryModel);
      return { ai, fallback: false, winner: "retry", model: primaryModel };
    } catch (retryErr) {
      console.warn("identify retry:", retryErr instanceof Error ? retryErr.message : "unknown");
      const again = earlyPriceHint;
      if (again?.itemType) {
        return {
          ai: {
            brand_name: again.brand || "Unknown",
            brand_confidence: again.confidence || 0,
            item_type: again.itemType,
            product_line: "",
            colour: "",
            item_type_bucket: "",
          },
          fallback: true,
          winner: "partial",
          model: primaryModel,
        };
      }
      return { ai: partialIdentification(), fallback: true, winner: "none", model: primaryModel };
    }
  }
}

async function firstValidIdentify(
  attempts: Array<Promise<{ ai: Record<string, unknown>; winner: string; model: string }>>,
): Promise<{ ai: Record<string, unknown>; winner: string; model: string }> {
  return await new Promise((resolve, reject) => {
    let pending = attempts.length;
    let lastError: unknown = new Error("identify failed");
    for (const attempt of attempts) {
      attempt.then((result) => {
        const ai = result.ai;
        if (validIdentify(ai)) resolve(result);
        else {
          pending -= 1;
          if (pending === 0) reject(lastError);
        }
      }).catch((err) => {
        lastError = err;
        pending -= 1;
        if (pending === 0) reject(err);
      });
    }
  });
}

async function identifyOnce(
  images: ValidatedScanImage[],
  timeoutMs: number,
  model = testScannerModel(),
): Promise<Record<string, unknown>> {
  const geminiKey = env("GEMINI_API_KEY");
  if (env("TEST_SCANNER_PROVIDER").toLowerCase() === "gemini" && geminiKey) {
    return callGeminiIdentify(images, timeoutMs, geminiKey);
  }
  return callIdentifyModel(images, model, timeoutMs, "");
}

async function callGeminiIdentify(
  images: ValidatedScanImage[],
  timeoutMs: number,
  key: string,
): Promise<Record<string, unknown>> {
  const model = env("TEST_SCANNER_GEMINI_MODEL") || "gemini-3.5-flash-lite";
  const image = images[0]!;
  const started = Date.now();
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [
            { inline_data: { mime_type: image.mimeType, data: image.cleanBase64 } },
            { text: IDENTIFY_PROMPT },
          ],
        }],
        generationConfig: {
          maxOutputTokens: 200,
          responseMimeType: "application/json",
          thinkingConfig: { thinkingBudget: 0 },
        },
      }),
    },
  );
  identifyTtftMs = Date.now() - started;
  if (!res.ok) throw new Error(`gemini ${res.status}`);
  const json = await res.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  const text = json.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
  if (!text) throw new Error("gemini empty");
  return expandIdentifyKeys(parseIdentifyJson(text));
}

async function callIdentifyModel(
  images: ValidatedScanImage[],
  model: string,
  timeoutMs: number,
  extraText: string,
): Promise<Record<string, unknown>> {
  const content: Array<Record<string, unknown>> = images.map((img) => ({
    type: "image",
    source: { type: "base64", media_type: img.mimeType, data: img.cleanBase64 },
  }));
  content.push({
    type: "text",
    text: extraText ? `OCR text already read from the photo:\n${extraText}` : "Identify this item.",
  });

  const res = await fetch(ANTHROPIC_URL, {
    method: "POST",
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      "x-api-key": anthropicKey(),
      "anthropic-version": "2026-10-21",
      "content-type": "application/json",
    },
    body: JSON.stringify(buildIdentifyRequest({ model, content, stream: true })),
  });
  if (!res.ok) {
    const detail = await res.text();
    if (res.status === 400) {
      console.warn(`identify ${model} 400:`, detail.slice(0, 180));
      if (thinkingCannotRetry(detail)) {
        return callIdentifyModelOmittingThinking(images, model, timeoutMs, extraText);
      }
      try {
        return await callIdentifyModelFinal(images, model, timeoutMs, extraText);
      } catch (finalErr) {
        console.warn("identify final fallback:", finalErr instanceof Error ? finalErr.message : "unknown");
        return callIdentifyModelJson(images, model, timeoutMs, extraText);
      }
    }
    throw new Error(`identify ${model} ${res.status} ${detail.slice(0, 180)}`);
  }
  const streamed = await readIdentifyStream(res.body, timeoutMs, (hint) => {
    earlyPriceHint = hint;
    if (earlyPriceStart) earlyPriceStart(hint);
  });
  identifyTtftMs = streamed.ttftMs;
  identifyUsage = streamed.usage;
  console.log(JSON.stringify({
    scanner: SCANNER_ID,
    event: "identify_usage",
    input_tokens: streamed.usage.inputTokens,
    output_tokens: streamed.usage.outputTokens,
    cache_read_tokens: streamed.usage.cacheReadTokens,
    cache_write_tokens: streamed.usage.cacheWriteTokens,
  }));
  if (streamed.stopReason === "max_tokens") {
    console.warn("identify stop_reason max_tokens");
    throw new Error("identify incomplete");
  }
  if (streamed.toolInput) {
    const expanded = expandIdentifyKeys(streamed.toolInput);
    if (!identifyHasItemType(expanded)) throw new Error("identify missing item type");
    return expanded;
  }
  if (streamed.text) {
    try {
      const expanded = expandIdentifyKeys(parseIdentifyJson(streamed.text));
      if (!identifyHasItemType(expanded)) throw new Error("identify missing item type");
      return expanded;
    } catch (err) {
      console.warn("identify stream parse:", err instanceof Error ? err.message : "unknown");
    }
  }
  console.warn("identify stream incomplete");
  const partial = earlyPriceHint;
  if (partial?.itemType) {
    return {
      brand_name: partial.brand || "Unknown",
      brand_confidence: partial.confidence || 0,
      item_type: partial.itemType,
      product_line: "",
      colour: "",
      item_type_bucket: "",
    };
  }
  throw new Error("identify missing item type");
}

/** Non-stream fallback: the completed message carries the tool_use input object. */
async function callIdentifyModelFinal(
  images: ValidatedScanImage[],
  model: string,
  timeoutMs: number,
  extraText: string,
): Promise<Record<string, unknown>> {
  const content: Array<Record<string, unknown>> = images.map((img) => ({
    type: "image",
    source: { type: "base64", media_type: img.mimeType, data: img.cleanBase64 },
  }));
  content.push({
    type: "text",
    text: extraText ? `OCR text already read from the photo:\n${extraText}` : "Identify this item.",
  });
  const res = await fetch(ANTHROPIC_URL, {
    method: "POST",
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      "x-api-key": anthropicKey(),
      "anthropic-version": "2026-10-21",
      "content-type": "application/json",
    },
    body: JSON.stringify(buildIdentifyRequest({ model, content, stream: false })),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`identify final ${res.status} ${detail.slice(0, 180)}`);
  }
  const payload = await res.json() as { stop_reason?: string };
  if (payload.stop_reason === "max_tokens") throw new Error("identify incomplete");
  const input = toolInputFromMessage(payload);
  if (input) return expandIdentifyKeys(input);
  const text = readModelText(payload);
  if (!text) throw new Error("identify empty");
  return expandIdentifyKeys(parseIdentifyJson(text));
}

async function callIdentifyModelJson(
  images: ValidatedScanImage[],
  model: string,
  timeoutMs: number,
  extraText: string,
): Promise<Record<string, unknown>> {
  const content: Array<Record<string, unknown>> = images.map((img) => ({
    type: "image",
    source: { type: "base64", media_type: img.mimeType, data: img.cleanBase64 },
  }));
  content.push({
    type: "text",
    text: extraText ? `OCR text already read from the photo:\n${extraText}` : "Identify this item.",
  });
  const res = await fetch(ANTHROPIC_URL, {
    method: "POST",
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      "x-api-key": anthropicKey(),
      "anthropic-version": "2026-10-21",
      "content-type": "application/json",
    },
    body: JSON.stringify(buildIdentifyRequest({ model, content, stream: false })),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`identify json ${res.status} ${detail.slice(0, 180)}`);
  }
  const payload = await res.json() as { stop_reason?: string };
  if (payload.stop_reason === "max_tokens") throw new Error("identify incomplete");
  const input = toolInputFromMessage(payload);
  if (input) return expandIdentifyKeys(input);
  const text = readModelText(payload);
  if (!text) throw new Error("identify empty");
  return expandIdentifyKeys(parseIdentifyJson(text));
}

let identifyTtftMs = 0;
let identifyUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

let earlyPriceHint: { brand: string; itemType: string; confidence: number } | null = null;
let earlyPriceStart: ((hint: { brand: string; itemType: string; confidence: number }) => void) | null = null;

async function ebayAppToken(): Promise<string | null> {
  if (ebayToken && Date.now() < ebayToken.expiresAtMs - 60_000) return ebayToken.value;
  const { id, secret } = ebayClient();
  if (!id || !secret) return null;
  const res = await fetch("https://api.ebay.com/identity/v1/oauth2/token", {
    method: "POST",
    signal: AbortSignal.timeout(EBAY_TIMEOUT_MS),
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${btoa(`${id}:${secret}`)}`,
    },
    body: "grant_type=client_credentials&scope=https://api.ebay.com/oauth/api_scope",
  });
  if (!res.ok) return null;
  const json = await res.json() as { access_token?: string; expires_in?: number };
  if (!json.access_token) return null;
  ebayToken = {
    value: json.access_token,
    expiresAtMs: Date.now() + (json.expires_in ?? 7200) * 1000,
  };
  return ebayToken.value;
}

async function searchEbayBrowse(keywords: string, brand: string, itemType: string): Promise<{
  listings: Listing[];
  total: number;
  prices: number[];
}> {
  const token = await ebayAppToken();
  if (!token || !keywords.trim()) return { listings: [], total: 0, prices: [] };
  const params = new URLSearchParams({
    q: keywords,
    limit: "40",
    filter: "itemLocationCountry:GB,priceCurrency:GBP,buyingOptions:{FIXED_PRICE|AUCTION}",
  });
  const res = await fetch(`https://api.ebay.com/buy/browse/v1/item_summary/search?${params}`, {
    signal: AbortSignal.timeout(EBAY_TIMEOUT_MS),
    headers: {
      Authorization: `Bearer ${token}`,
      "X-EBAY-C-MARKETPLACE-ID": "EBAY_GB",
      Accept: "application/json",
    },
  });
  if (!res.ok) return { listings: [], total: 0, prices: [] };
  const json = await res.json() as { itemSummaries?: Array<Record<string, unknown>>; total?: number };
  const listings: Listing[] = [];
  for (const item of json.itemSummaries ?? []) {
    const title = String(item.title ?? "").trim();
    const priceObj = item.price as { value?: string | number; currency?: string } | undefined;
    const price = Number(priceObj?.value);
    if (!title || !Number.isFinite(price) || price <= 0.5) continue;
    if (String(priceObj?.currency ?? "GBP").toUpperCase() !== "GBP") continue;
    const image = item.image as { imageUrl?: string } | undefined;
    const hay = title.toLowerCase();
    let relevance = 0;
    if (brand && hay.includes(brand.toLowerCase())) relevance += 0.4;
    if (itemType && hay.includes(itemType.toLowerCase())) relevance += 0.3;
    listings.push({
      title,
      price: Math.round(price * 100) / 100,
      image_url: String(image?.imageUrl ?? ""),
      listing_url: String(item.itemWebUrl ?? ""),
      days_ago: null,
      relevance_score: relevance,
      condition: String(item.condition ?? ""),
    });
  }
  listings.sort((a, b) => b.relevance_score - a.relevance_score);
  return {
    listings: listings.slice(0, 24),
    total: typeof json.total === "number" ? json.total : listings.length,
    prices: listings.map((l) => l.price),
  };
}

function comparablesFromListings(listings: Listing[], scanBrand: string) {
  const top = listings.slice(0, 5).map((listing, i) => ({
    id: `fast-ebay-${i}`,
    platform: "ebay" as const,
    title: listing.title,
    price: listing.price,
    date_at: null,
    days_ago: null,
    match_percent: Math.round(Math.min(0.95, 0.55 + listing.relevance_score) * 100),
    url: listing.listing_url,
  }));
  const prices = top.map((row) => row.price);
  const avg = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : null;
  const empty = { top5: [], strong_match_count: 0, low_confidence: true };
  return {
    ebay: { top5: top, strong_match_count: top.length, low_confidence: top.length < 3 },
    vinted: empty,
    depop: empty,
    all_passing: top,
    average_price: avg,
    overall_confidence: top.length >= 3 ? 0.7 : 0.4,
    brand: scanBrand,
  };
}

serve(withRequestLog("test-scanner-1", async (req, log: RequestLogHandle) => {
  if (req.method === "OPTIONS") return browserPreflightResponse(req);
  const started = Date.now();
  let admin: SupabaseClient | null = null;
  let userId: string | null = null;
  let quotaHeld = false;

  try {
    let raw: Record<string, unknown>;
    try {
      raw = await req.json() as Record<string, unknown>;
    } catch {
      return jsonResponse(req, { error: "Invalid JSON body" }, 400);
    }
    const body = pickBody(raw, BODY_KEYS);
    const images: ValidatedScanImage[] = [];
    if (Array.isArray(body.images) && body.images.length > 0) {
      for (const item of body.images.slice(0, 3)) {
        const rec = item as Record<string, unknown>;
        const validated = validateScanImageInput(
          req,
          String(rec.base64 ?? rec.image_base64 ?? ""),
          typeof rec.mime === "string" ? rec.mime : typeof rec.mimeType === "string" ? rec.mimeType : undefined,
        );
        if (validated instanceof Response) return validated;
        images.push(validated);
      }
    } else {
      const imageRaw = body.imageBase64 ?? body.image_base64;
      if (typeof imageRaw !== "string" || !imageRaw.trim()) {
        return jsonResponse(req, { error: "No image provided" }, 400);
      }
      const validated = validateScanImageInput(
        req,
        imageRaw,
        typeof body.mimeType === "string" ? body.mimeType : typeof body.image_type === "string" ? body.image_type : undefined,
      );
      if (validated instanceof Response) return validated;
      images.push(validated);
    }

    const authStarted = Date.now();
    userId = await getUserId(req);
    const authMs = Date.now() - authStarted;
    if (!userId) return jsonResponse(req, { error: "Sign in to scan" }, 401);
    log.setUser(userId);

    admin = getAdmin();

    const dryRun = body.dry_run === true;
    const bypassCache = body.bypass_cache === true;
    const charityFloor = body.charity_floor === true;
    const streamWanted = body.stream === true || body.stream === "true";
    const phash = normalisePhash(body.perceptual_hash);

    const prepStarted = Date.now();
    const prepared = await Promise.all(images.map((image) => downscaleScanImage(image, SERVER_MAX_LONG_EDGE)));
    const prepMs = Date.now() - prepStarted;
    const primary = prepared[0]!;

    const tokenPrefetch = ebayAppToken().catch(() => null);
    const fingerprintStarted = Date.now();
    const fingerprintPromise = fingerprintFromMultipleScanBase64(prepared.map((img) => img.cleanBase64))
      .then((sha) => ({ sha, ms: Date.now() - fingerprintStarted }))
      .catch(() => ({ sha: "", ms: Date.now() - fingerprintStarted }));

    const gateStarted = Date.now();
    const gatePromise = (async () => {
      if (!admin || dryRun) {
        return { limited: null as Response | null, quotaMessage: null as string | null, quotaCounted: false, ms: 0 };
      }
      const [{ data: profile }, ] = await Promise.all([
        admin.from("profiles").select("plan, scans_limit, token_balance").eq("id", userId).maybeSingle(),
      ]);
      const limited = await enforceUserRateLimit({
        admin,
        userId: userId!,
        functionSlug: RATE_LIMIT_SLUG_ANALYSE_ITEM,
        req,
      });
      if (limited) {
        return { limited, quotaMessage: null as string | null, quotaCounted: false, ms: Date.now() - gateStarted };
      }
      const blocked = scanQuotaBlock(profile);
      if (blocked) {
        return { limited: null, quotaMessage: blocked, quotaCounted: false, ms: Date.now() - gateStarted };
      }
      if (charityFloor) {
        return { limited: null, quotaMessage: null, quotaCounted: false, ms: Date.now() - gateStarted };
      }
      const consumed = await consumeScanQuota(admin, userId!);
      return {
        limited: null,
        quotaMessage: consumed.ok ? null : consumed.message,
        quotaCounted: consumed.ok && consumed.counted,
        ms: Date.now() - gateStarted,
      };
    })();

    const brandsPromise = loadBrands(admin);
    const ocrPromise = withTimeout(googleOcrCues(primary), VISION_OCR_TIMEOUT_MS, "ocr").catch(() => ({
      text: "",
      logoBrand: "",
      logoConfidence: 0,
    }));
    type PriceLookup = [
      { data: Record<string, unknown> | null },
      { listings: Listing[]; total: number; prices: number[] },
      { data: WhitelistRow[] | null },
    ];
    let speculative: { brand: string; query: string; lookup: Promise<PriceLookup> } | null = null;
    const speculativeReady = Promise.all([ocrPromise, brandsPromise]).then(([ocrEarly, catalogueEarly]) => {
      const cue = brandFromOcrText(`${ocrEarly.text}\n${ocrEarly.logoBrand}`, catalogueEarly);
      const brand = cue.brand || canonicalBrand(ocrEarly.logoBrand, catalogueEarly);
      if (!brand || cue.confidence < 0.8) return;
      const itemType = itemTypeFromText(ocrEarly.text);
      const query = buildFastSearchQuery({
        brand,
        brandTrusted: true,
        productLine: "",
        itemType,
        colour: "",
        material: "",
      });
      console.log(JSON.stringify({
        scanner: SCANNER_ID,
        event: "ocr_brand",
        brand,
        item_type: itemType,
        at_ms: Date.now() - started,
      }));
      speculative = {
        brand,
        query,
        lookup: lookupPrices(query, brand, itemType) as Promise<PriceLookup>,
      };
      console.log(JSON.stringify({
        scanner: SCANNER_ID,
        event: "price_fetch_start",
        source: "ocr",
        at_ms: Date.now() - started,
      }));
    }).catch(() => undefined);
    const identifyStarted = Date.now();
    earlyPriceStart = (hint) => {
      if (speculative || !hint.brand || hint.brand.toLowerCase() === "unknown") return;
      const query = buildFastSearchQuery({
        brand: hint.brand,
        brandTrusted: true,
        productLine: "",
        itemType: hint.itemType,
        colour: "",
        material: "",
      });
      speculative = {
        brand: hint.brand,
        query,
        lookup: lookupPrices(query, hint.brand, hint.itemType) as Promise<PriceLookup>,
      };
      console.log(JSON.stringify({
        scanner: SCANNER_ID,
        event: "price_fetch_start",
        source: "partial_identify",
        brand: hint.brand,
        item_type: hint.itemType,
        at_ms: Date.now() - started,
      }));
    };
    const identifyPromise = identifyWithFallback(prepared);

    const [gate, finger, ocr, catalogue, identified] = await Promise.all([
      gatePromise,
      fingerprintPromise,
      ocrPromise,
      brandsPromise,
      identifyPromise,
    ]);
    void tokenPrefetch;
    if (gate.limited) return gate.limited;
    if (gate.quotaMessage) {
      return jsonResponse(req, { error: gate.quotaMessage, message: gate.quotaMessage }, 402);
    }
    const quotaCounted = gate.quotaCounted === true;
    quotaHeld = quotaCounted;

    const sha = finger.sha;
    if (admin && !bypassCache && sha) {
      const keys = [`sha:${sha}`, phash ? `ph:${phash}` : ""].filter(Boolean);
      const { data: cached, error: cacheErr } = await admin
        .from(CACHE_TABLE)
        .select("payload, created_at")
        .in("cache_key", keys)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (cacheErr && !cacheTableWarningLogged) {
        cacheTableWarningLogged = true;
        console.warn("scan_test1_cache lookup skipped:", cacheErr.message);
      }
      const created = cached?.created_at ? Date.parse(String(cached.created_at)) : 0;
      if (cached?.payload && Date.now() - created < 48 * 60 * 60 * 1000) {
        const payload = {
          ...(cached.payload as Record<string, unknown>),
          scanId: crypto.randomUUID(),
          identification_from_cache: true,
          fingerprint_from_cache: true,
          scanner: SCANNER_ID,
          quota_counted: quotaCounted,
          scanPersist: { ok: true, skipped: true, reason: "deferred" },
          timings_ms: {
            auth: authMs,
            prep: prepMs,
            gate: gate.ms,
            fingerprint: finger.ms,
            total: Date.now() - started,
            cache: true,
          },
        };
        if (admin && !dryRun && !charityFloor) {
          schedule(persistScan({
            admin,
            userId: userId!,
            scanId: String(payload.scanId),
            ai: (payload.ai as Record<string, unknown>) ?? {},
            brandName: String((payload.ai as Record<string, unknown> | undefined)?.brand_name ?? "Unknown"),
            condition: normaliseCondition((payload.ai as Record<string, unknown> | undefined)?.condition_grade),
            margin: (payload.margin as ReturnType<typeof buildMargin>) ?? buildMargin(Number(payload.resale_price ?? 0) || 1, 0),
            decision: String(payload.decision ?? "MAYBE"),
            fingerprint: String(payload.fingerprint ?? ""),
            full: payload,
            sha,
            phash: phash ?? "",
            listings: [],
          }));
        }
        if (streamWanted) {
          return ndjson(req, [
            { event: "analysis", data: { ai: payload.ai, searchQuery: payload.searchQuery, scanId: payload.scanId } },
            { event: "complete", data: payload },
          ]);
        }
        return jsonResponse(req, payload, 200);
      }
    }

    const modelRaw = identified.ai;
    const identifyMsMeasured = Date.now() - identifyStarted;

    const ocrHit = brandFromOcrText(
      `${ocr.text}\n${ocr.logoBrand}\n${String(modelRaw.visible_text ?? "")}`,
      catalogue,
    );
    let merged = mergeBrandEvidence({
      modelBrand: String(modelRaw.brand_name ?? ""),
      modelConfidence: readConfidence(modelRaw.brand_confidence),
      ocrBrand: ocrHit.brand,
      ocrConfidence: ocrHit.confidence,
      logoBrand: ocr.logoBrand,
      logoConfidence: ocr.logoConfidence,
      catalogue,
      itemType: String(modelRaw.item_type ?? earlyPriceHint?.itemType ?? ""),
      ocrExact: ocrHit.exact,
    });
    const streamedBrand = earlyPriceHint?.brand?.trim() ?? "";
    if (!merged.brand && streamedBrand && streamedBrand.toLowerCase() !== "unknown") {
      merged = {
        brand: canonicalBrand(streamedBrand, catalogue) || streamedBrand,
        confidence: earlyPriceHint?.confidence || readConfidence(modelRaw.brand_confidence) || 0.7,
        source: "model",
      };
    }

    console.log(JSON.stringify({
      scanner: SCANNER_ID,
      event: "identify_result",
      brand: merged.brand || "Unknown",
      brand_confidence: merged.confidence,
      model_brand: String(modelRaw.brand_name ?? ""),
      model_confidence: readConfidence(modelRaw.brand_confidence),
      brand_source: merged.source,
      item_type: String(modelRaw.item_type ?? ""),
      item_type_bucket: String(modelRaw.item_type_bucket ?? ""),
      item_type_bucket_raw: modelRaw.item_type_bucket ?? null,
    }));

    let ai: Record<string, unknown> = {
      ...modelRaw,
      brand_name: merged.brand || "Unknown",
      brand_confidence: merged.confidence,
      condition_grade: normaliseCondition(modelRaw.condition_grade),
      item_type_bucket: normaliseItemBucket(modelRaw.item_type_bucket),
      colour: String(modelRaw.colour ?? ""),
      item_type: correctItemType(String(modelRaw.item_type ?? ""), merged.brand, `${ocr.text} ${String(modelRaw.product_line ?? "")}`),
      product_line: String(modelRaw.product_line ?? ""),
      material: String(modelRaw.material ?? ""),
    };

    let brandTrusted = Boolean(merged.brand) && !["unknown", "unbranded", "none"].includes(merged.brand.toLowerCase());
    let searchQuery = buildFastSearchQuery({
      brand: merged.brand,
      brandTrusted,
      productLine: String(ai.product_line ?? ""),
      itemType: String(ai.item_type ?? ""),
      colour: String(ai.colour ?? ""),
      material: String(ai.material ?? ""),
      modelQuery: String(modelRaw.search_query ?? ""),
    });

    let secondPass = false;
    const runSecondPass = async (): Promise<boolean> => {
      if (!shouldRefineBrand(merged.brand || String(ai.brand_name ?? ""), readConfidence(ai.brand_confidence))) {
        return false;
      }
      try {
        const retry = await callIdentifyModel(
          prepared,
          testScannerSecondPassModel(),
          SECOND_PASS_TIMEOUT_MS,
          ocr.text.trim(),
        );
        secondPass = true;
        const refined = applyRefineBrand({
          currentBrand: String(ai.brand_name ?? merged.brand ?? ""),
          currentConfidence: readConfidence(ai.brand_confidence),
          nextBrand: String(retry.brand_name ?? ""),
          nextConfidence: readConfidence(retry.brand_confidence),
        });
        if (!refined.changed) return false;
        merged = { brand: refined.brand, confidence: refined.confidence, source: "model" };
        ai = {
          ...ai,
          brand_name: refined.brand,
          brand_confidence: refined.confidence,
          item_type: correctItemType(String(retry.item_type ?? ai.item_type ?? ""), refined.brand, ocr.text) || String(ai.item_type ?? ""),
          product_line: String(retry.product_line ?? ai.product_line ?? "") || String(ai.product_line ?? ""),
        };
        brandTrusted = true;
        searchQuery = stripPlaceholderQuery(buildFastSearchQuery({
          brand: refined.brand,
          brandTrusted: true,
          productLine: String(ai.product_line ?? ""),
          itemType: String(ai.item_type ?? ""),
          colour: String(ai.colour ?? ""),
          material: String(ai.material ?? ""),
          modelQuery: "",
        }));
        ai.search_query = searchQuery;
        return true;
      } catch (err) {
        console.warn("second pass skipped:", err instanceof Error ? err.message : "unknown");
        return false;
      }
    };

    const priced = buildPricingSearch(ai);
    ai = {
      ...ai,
      brand_name: priced.brand || merged.brand || "Unknown",
      brand_guess: priced.brandGuess || merged.brand,
      brand_needs_check: priced.brandNeedsCheck,
      product_line: priced.productLine,
    };
    if (brandTrusted) {
      searchQuery = buildFastSearchQuery({
        brand: merged.brand,
        brandTrusted: true,
        productLine: priced.productLine || String(ai.product_line ?? ""),
        itemType: String(ai.item_type ?? ""),
        colour: String(ai.colour ?? ""),
        material: String(ai.material ?? ""),
        modelQuery: searchQuery,
      });
    }
    searchQuery = stripPlaceholderQuery(searchQuery);
    ai.search_query = searchQuery;

    const identifyMs = identifyMsMeasured;
    const scanId = crypto.randomUUID();
    const fingerprint = fastFingerprintId(
      String(ai.brand_guess ?? ai.brand_name ?? ""),
      String(ai.item_type ?? ""),
      String(ai.colour ?? ""),
      String(ai.condition_grade ?? "GOOD"),
    );

    const analysisEvent = {
      event: "analysis",
      data: {
        ai,
        imageUrl: "",
        searchQuery,
        scanId,
        fingerprint,
        identification_from_cache: false,
        scanner: SCANNER_ID,
      },
    };

    const finish = async (persist = true) => {
      if (!merged.brand) {
        ai.brand_name = "Unknown";
        brandTrusted = false;
        searchQuery = stripPlaceholderQuery(buildFastSearchQuery({
          brand: "",
          brandTrusted: false,
          productLine: String(ai.product_line ?? ""),
          itemType: String(ai.item_type ?? ""),
          colour: String(ai.colour ?? ""),
          material: "",
        }));
      }
      const priceStarted = Date.now();
      let brandName = String(ai.brand_name ?? "Unknown");
      const itemType = String(ai.item_type ?? "");
      await speculativeReady;
      const speculativeHit = speculative as { brand: string; query: string; lookup: Promise<PriceLookup> } | null;
      const itemNoun = itemType.trim().toLowerCase().split(/\s+/).pop() ?? "";
      const canReuse = Boolean(
        speculativeHit &&
        brandName !== "Unknown" &&
        speculativeHit.brand.toLowerCase() === brandName.toLowerCase() &&
        true,
      );
      let [brandRow, browse, whitelist] = canReuse && speculativeHit
        ? await speculativeHit.lookup
        : await lookupPrices(searchQuery, brandName, itemType);

      const brandData = (brandRow as { data: Record<string, unknown> | null }).data ?? null;
      console.log(JSON.stringify({
        scanner: SCANNER_ID,
        event: "item_type_bucket",
        raw: modelRaw.item_type_bucket ?? null,
        brand: brandName,
        item_type: itemType,
      }));
      ai.item_type_bucket = computeItemBucket({
        brand: brandName,
        itemType,
        brandTier: String(brandData?.brand_tier ?? ""),
        modelBucket: modelRaw.item_type_bucket,
      });
      const baseline = Number(brandData?.baseline_resale_gbp ?? 40) || 40;
      const band = whitelistPriceBand(((whitelist as { data: WhitelistRow[] | null }).data ?? []), itemType);
      const condition = normaliseCondition(ai.condition_grade);
      const relevantPrices = relevantBrowsePrices(browse.listings, brandName, itemType, condition);
      const pricedResale = resolveFastResale({
        browsePrices: relevantPrices.length > 0 ? relevantPrices : browse.prices,
        browseTotal: browse.total,
        whitelistMedian: band.median,
        whitelistCount: band.count,
        brandBaseline: baseline,
        conditionGrade: condition,
      });
      const compCount = Math.max(pricedResale.compCount, browse.listings.length);
      const insufficient = compCount < MIN_EBAY_COMPS_FOR_DISPLAY && pricedResale.source !== "item_whitelist";
      const buyPrice = body.buy_price ? parseFloat(String(body.buy_price)) : 0;
      let margin = buildMargin(pricedResale.resaleGbp, Number.isFinite(buyPrice) ? buyPrice : 0);
      if (insufficient) {
        margin = { ...margin, resale_gbp: 0, platform_fee_gbp: 0, net_profit_gbp: null, max_buy_price_gbp: 0, roi_percent: null };
      }
      const decision = listingDecision(insufficient, margin.net_profit_gbp);
      const comparables = comparablesFromListings(browse.listings, brandName);
      const flip = calculateFlipScore({
        ebaySoldCards: browse.listings.map(() => ({ days_ago: null })),
        ebayPrices: browse.prices,
        brandRow: brandData,
        condition_grade: condition,
        buy_price_gbp: margin.buy_price_gbp,
        net_profit_gbp: margin.net_profit_gbp,
        roi_percent: margin.roi_percent,
        resale_gbp: margin.resale_gbp,
        liveListingTotal: Math.max(1, browse.listings.length),
        soldMarkersOnPage: browse.total,
        month: new Date().getUTCMonth() + 1,
        itemKeywords: [brandName, itemType, String(ai.colour ?? "")],
      });
      const bucket = String(ai.item_type_bucket ?? "MED").toUpperCase();
      const mScore = calculateMScore({
        soldLast7: flip.breakdown.sold_velocity.d7,
        soldLast30: flip.breakdown.sold_velocity.d30,
        liveListings: Math.max(1, browse.listings.length),
        avgPrice: pricedResale.resaleGbp,
        minPrice: browse.prices.length ? Math.min(...browse.prices) : pricedResale.resaleGbp,
        maxPrice: browse.prices.length ? Math.max(...browse.prices) : pricedResale.resaleGbp,
        netProfit: margin.net_profit_gbp ?? 0,
        brandTier: mScoreTierFromBrandRow(brandData, ["HIGH", "MED", "LOW"].includes(bucket) ? bucket : "MED"),
        conditionGrade: condition,
        itemType,
        brandConfidence: readConfidence(ai.brand_confidence),
        buyPrice: margin.buy_price_gbp ?? 0,
        listingCountUsed: browse.prices.length,
        month: new Date().getUTCMonth() + 1,
      });

      const full: Record<string, unknown> = {
        ai,
        brand: brandData,
        livePrices: {
          ebay: { avg: insufficient ? 0 : margin.resale_gbp, listings: browse.listings.length, soldCount: browse.total, scraped: browse.listings.length > 0 },
          vinted: { avg: 0, listings: 0, scraped: false },
          depop: { avg: 0, listings: 0, scraped: false },
        },
        searchQuery,
        optimised_query: searchQuery,
        scanId,
        imageUrl: "",
        margin,
        resale_price: insufficient ? null : margin.resale_gbp,
        insufficient_sold_data: insufficient,
        ebay_sold_comp_count: compCount,
        ebay_low_confidence: insufficient,
        ebay_average_sold_price: pricedResale.resaleGbp,
        min_sold_comps_required: MIN_EBAY_COMPS_FOR_DISPLAY,
        decision,
        fingerprint,
        share_token: null,
        scanPersist: { ok: false, skipped: true, reason: dryRun || charityFloor ? "dry_run" : "deferred" },
        scraped_at: new Date().toISOString(),
        used_fallback_resale: !pricedResale.usedLiveEbay,
        price_extraction_method: pricedResale.source,
        price_extraction_methods: { ebay: pricedResale.source },
        quota_counted: quotaCounted,
        sold_comp_previews: browse.listings.slice(0, 3).map((listing, i) => ({
          id: `fast-preview-${scanId.slice(0, 8)}-${i}`,
          scan_id: scanId,
          platform: "ebay",
          title: listing.title,
          price_gbp: listing.price,
          image_url: listing.image_url || null,
          listing_url: listing.listing_url || null,
          days_ago: null,
        })),
        flip_score: flip.score,
        flip_score_breakdown: flip.breakdown,
        m_score: mScore.score,
        m_score_breakdown: mScore,
        sold_velocity: { d7: flip.breakdown.sold_velocity.d7, d30: flip.breakdown.sold_velocity.d30 },
        vision_trend_hint: Number(ai.trend_score ?? 5) || 5,
        comparables,
        comparables_average_price: comparables.average_price,
        comparables_overall_confidence: comparables.overall_confidence,
        identification_from_cache: false,
        scanner: SCANNER_ID,
        second_pass: secondPass,
        identify_winner: identified.winner,
        identify_model: identified.model,
        brand_source: merged.source,
        brand_confidence: readConfidence(ai.brand_confidence),
        price_source: pricedResale.source,
        timings_ms: {
          auth: authMs,
          prep: prepMs,
          gate: gate.ms,
          fingerprint: finger.ms,
          identify: identifyMs,
          identify_winner: identified.winner,
          identify_model: identified.model,
          price: Date.now() - priceStarted,
          time_to_identification: identifyMsMeasured + authMs,
          time_to_first_token: identifyTtftMs,
          identify_input_tokens: identifyUsage.inputTokens,
          identify_output_tokens: identifyUsage.outputTokens,
          identify_cache_read_tokens: identifyUsage.cacheReadTokens,
          identify_cache_write_tokens: identifyUsage.cacheWriteTokens,
          time_to_price: Date.now() - started,
          total: Date.now() - started,
        },
        identify_fallback: identified.fallback,
        pipeline_report: {
          pipeline_status: insufficient ? "partial" : "ok",
          issue_category: "none",
          primary_code: null,
          user_message: insufficient ? "Limited data — browse manually" : "",
          stages: {
            vision: { status: "ok" },
            ebay_scrape: { status: browse.listings.length ? "ok" : "warn", code: "browse_api" },
            pricing: { status: insufficient ? "warn" : "ok" },
          },
        },
      };

      if (persist && admin && !dryRun && !charityFloor) {
        full.scanPersist = { ok: true, skipped: true, reason: "deferred" };
        schedule(persistScan({
          admin,
          userId: userId!,
          scanId,
          ai,
          brandName,
          condition,
          margin,
          decision,
          fingerprint,
          full: { ...full },
          sha,
          phash,
          listings: browse.listings,
        }));
      }
      return full;
    };

    if (streamWanted) {
      const cors = corsHeadersForRequest(req);
      const enc = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          let closed = false;
          const close = () => {
            if (closed) return;
            closed = true;
            controller.close();
          };
          const push = (obj: unknown) => {
            if (!closed) controller.enqueue(enc.encode(`${JSON.stringify(obj)}\n`));
          };
          try {
            push(analysisEvent);
            const full = await finish();
            push({ event: "complete", data: { ...full, searchQuery, ai } });
            // C19 and N01 were Unknown, so refine looked eligible and the stream
            // stayed open for a second pass that emitted no refine. Close now.
            close();
            const refinePending = shouldRefineBrand(
              String(ai.brand_name ?? merged.brand ?? ""),
              readConfidence(ai.brand_confidence),
            );
            if (!refinePending) return;
            try {
              const changed = await runSecondPass();
              if (changed && admin && !dryRun && !charityFloor) {
                const refined = await finish(false);
                schedule(admin.from("scans").update({
                  brand_name: String(ai.brand_name ?? "Unknown"),
                  brand_confidence: Math.round(Math.min(1, Math.max(0, Number(ai.brand_confidence ?? 0) || 0)) * 1000) / 1000,
                  item_type_bucket: normaliseItemBucket(ai.item_type_bucket),
                  expected_resale_gbp: refined.resale_price,
                  resale_adj_gbp: refined.resale_price,
                }).eq("id", scanId));
              }
            } catch (refineErr) {
              console.warn("second pass after complete:", refineErr instanceof Error ? refineErr.message : "unknown");
            }
          } catch (err) {
            push({
              event: "error",
              message: err instanceof Error ? err.message : "Scan failed",
              status: 500,
            });
            if (admin) await recordScanFailureStreak(admin, userId);
            if (admin && quotaHeld && userId) {
              await refundScanQuota(admin, userId);
              quotaHeld = false;
            }
          } finally {
            close();
          }
        },
      });
      return new Response(stream, { status: 200, headers: { ...cors, "Content-Type": "application/x-ndjson" } });
    }

    return jsonResponse(req, await finish(), 200);
  } catch (err) {
    console.error("test-scanner-1:", err instanceof Error ? err.message : "unknown");
    if (admin) await recordScanFailureStreak(admin, userId);
    if (admin && quotaHeld && userId) await refundScanQuota(admin, userId);
    return jsonResponse(req, { error: "Scan failed", message: "Internal server error" }, 500);
  }
}));

function ndjson(req: Request, events: unknown[]): Response {
  const body = events.map((event) => JSON.stringify(event)).join("\n") + "\n";
  return new Response(body, {
    status: 200,
    headers: { ...corsHeadersForRequest(req), "Content-Type": "application/x-ndjson" },
  });
}

async function persistScan(args: {
  admin: SupabaseClient;
  userId: string;
  scanId: string;
  ai: Record<string, unknown>;
  brandName: string;
  condition: string;
  margin: ReturnType<typeof buildMargin>;
  decision: string;
  fingerprint: string;
  full: Record<string, unknown>;
  sha: string;
  phash: string | null;
  listings: Listing[];
}) {
  const { error } = await args.admin.from("scans").insert({
    id: args.scanId,
    user_id: args.userId,
    brand_name: args.brandName,
    brand_confidence: Math.round(Math.min(1, Math.max(0, Number(args.ai.brand_confidence ?? 0) || 0)) * 1000) / 1000,
    item_type_bucket: normaliseItemBucket(args.ai.item_type_bucket),
    condition_grade: args.condition,
    trend_score: Math.round(Math.min(15, Math.max(0, Number(args.ai.trend_score ?? 5) || 5))),
    flip_score: args.full.flip_score,
    flip_score_breakdown: args.full.flip_score_breakdown,
    m_score: Math.round(Number(args.full.m_score ?? 0) || 0),
    m_score_breakdown: args.full.m_score_breakdown,
    buy_price_gbp: args.margin.buy_price_gbp,
    expected_resale_gbp: args.full.resale_price,
    resale_adj_gbp: args.full.resale_price,
    net_gbp: args.margin.net_profit_gbp,
    profit_gbp: args.margin.net_profit_gbp,
    roi: args.margin.roi_percent,
    mode: "STANDARD",
    platform: "web",
    decision: args.decision,
    fingerprint: args.fingerprint,
  });
  if (error && error.code !== "23505") {
    console.warn("fast scans insert:", error.message);
    return { ok: false as const, error: { code: String(error.code ?? "insert"), message: error.message } };
  }

  schedule((async () => {
    if (args.listings.length > 0) {
      const { error: cacheErr } = await args.admin.from("listing_cache").insert(
        args.listings.slice(0, 12).map((listing) => ({
          scan_id: args.scanId,
          platform: "ebay",
          title: listing.title,
          price_gbp: listing.price,
          image_url: listing.image_url || null,
          listing_url: listing.listing_url || null,
          days_ago: null,
          relevance_score: listing.relevance_score,
        })),
      );
      if (cacheErr) console.warn("fast listing_cache:", cacheErr.message);
    }
    const payload = { ...args.full, scanPersist: { ok: true } };
    const rows = [
      { cache_key: `sha:${args.sha}`, phash: args.phash, payload },
      ...(args.phash ? [{ cache_key: `ph:${args.phash}`, phash: args.phash, payload }] : []),
    ];
    const { error: fastErr } = await args.admin.from(CACHE_TABLE).upsert(rows, { onConflict: "cache_key" });
    if (fastErr && !cacheTableWarningLogged) {
      cacheTableWarningLogged = true;
      console.warn("scan_test1_cache:", fastErr.message);
    }
  })());

  return { ok: true as const, share_token: null };
}

async function consumeScanQuota(
  admin: SupabaseClient,
  userId: string,
): Promise<{ ok: boolean; counted: boolean; message: string | null }> {
  const { data, error } = await admin.rpc("consume_scan_quota", { p_user_id: userId });
  if (!error) {
    const message = String(data ?? "ok");
    if (message === "ok") return { ok: true, counted: true, message: null };
    return { ok: false, counted: false, message };
  }
  console.warn("consume_scan_quota unavailable:", error.message);
  const { data: profile } = await admin
    .from("profiles")
    .select("plan, scans_limit, token_balance")
    .eq("id", userId)
    .maybeSingle();
  const blocked = scanQuotaBlock(profile);
  return { ok: !blocked, counted: false, message: blocked };
}

async function refundScanQuota(admin: SupabaseClient, userId: string) {
  const { error } = await admin.rpc("refund_scan_quota", { p_user_id: userId });
  if (error) console.warn("refund_scan_quota:", error.message);
}

async function lookupPrices(query: string, brand: string, itemType: string) {
  const admin = getAdmin();
  return Promise.all([
    admin && brand && brand !== "Unknown"
      ? admin.from("brands")
        .select("brand_name, brand_tier, baseline_resale_gbp, ebay_min, ebay_max, display_tier")
        .ilike("brand_name", brand)
        .limit(1)
        .maybeSingle()
      : Promise.resolve({ data: null }),
    withTimeout(searchEbayBrowse(query, brand && brand !== "Unknown" ? brand : "", itemType), EBAY_TIMEOUT_MS + 200, "ebay")
      .catch(() => ({ listings: [] as Listing[], total: 0, prices: [] as number[] })),
    admin && brand && brand !== "Unknown"
      ? cachedWhitelist(admin, brand)
      : Promise.resolve({ data: [] as WhitelistRow[] }),
  ]);
}

const whitelistMemory = new Map<string, { rows: WhitelistRow[]; at: number }>();

async function cachedWhitelist(admin: SupabaseClient, brand: string) {
  const key = brand.trim().toLowerCase();
  const hit = whitelistMemory.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return { data: hit.rows };
  const result = await admin.from("item_whitelist")
    .select("brand, item_type, listing_title, price, platform, image_url, listing_url, date_sold, condition")
    .ilike("brand", brand)
    .limit(80);
  if (!result.error && Array.isArray(result.data)) {
    whitelistMemory.set(key, { rows: result.data as WhitelistRow[], at: Date.now() });
  }
  return result;
}

void prewarmJwks(env("SUPABASE_URL"));
void ebayAppToken();
