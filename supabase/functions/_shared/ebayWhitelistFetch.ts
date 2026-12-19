/**
 * Official eBay Buy APIs for the price whitelist.
 *
 * Default: Browse API `item_summary/search` (active GB listings, asking prices).
 * Optional: Marketplace Insights `item_sales/search` (sold), gated by
 * EBAY_MARKETPLACE_INSIGHTS_ENABLED (default off — Limited Release, needs eBay approval).
 *
 * OAuth client-credentials. Prefers EBAY_CLIENT_ID / EBAY_CLIENT_SECRET and
 * falls back to EBAY_APP_ID / EBAY_CERT_ID.
 *
 * Finding API findCompletedItems is decommissioned and is not used.
 */
import { ebayClientCredentials } from "./ebayAppToken.ts";

export const EBAY_MARKETPLACE_ID = "EBAY_GB";
export const BROWSE_SEARCH_PATH = "/buy/browse/v1/item_summary/search";
export const INSIGHTS_SEARCH_PATH = "/buy/marketplace-insights/v1_beta/item_sales/search";
const OAUTH_SCOPE = "https://api.ebay.com/oauth/api_scope";
const INSIGHTS_SCOPE = "https://api.ebay.com/oauth/api_scope/buy.marketplace.insights";
const REQUEST_TIMEOUT_MS = 18_000;
const SEARCH_LIMIT = 50;
const MAX_ATTEMPTS = 4;
const MIN_GAP_MS = 220;

export type EbayWhitelistListing = {
  listing_id: string;
  listing_title: string;
  price: number;
  condition: string | null;
  category: string | null;
  listing_url: string | null;
  image_url: string | null;
  date_sold: string | null;
};

export type EbayEnvReader = {
  get(name: string): string | undefined;
};

export type EbayFetchDeps = {
  env?: EbayEnvReader;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

type TokenCache = { value: string; expiresAtMs: number; insights: boolean };

let cachedToken: TokenCache | null = null;
let lastRequestAtMs = 0;

function denoEnv(): EbayEnvReader {
  return {
    get(name: string) {
      try {
        return Deno.env.get(name);
      } catch {
        return undefined;
      }
    },
  };
}

export function ebayApiHost(env: EbayEnvReader = denoEnv()): string {
  const name = (env.get("EBAY_ENV") ?? "production").toLowerCase();
  if (name === "sandbox") return "https://api.sandbox.ebay.com";
  return "https://api.ebay.com";
}

export function marketplaceInsightsEnabled(env: EbayEnvReader = denoEnv()): boolean {
  const raw = (env.get("EBAY_MARKETPLACE_INSIGHTS_ENABLED") ?? "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

export function parseGbpAmount(raw: unknown): number | null {
  const n = typeof raw === "string" ? parseFloat(raw) : typeof raw === "number" ? raw : NaN;
  if (!Number.isFinite(n) || n <= 0.5 || n > 5000) return null;
  return Math.round(n * 100) / 100;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function gbpPriceFrom(priceObj: unknown): number | null {
  const rec = asRecord(priceObj);
  if (!rec) return null;
  const currency = String(rec.currency ?? "GBP").toUpperCase();
  if (currency && currency !== "GBP") return null;
  return parseGbpAmount(rec.value);
}

/** Parse one Browse API item summary. */
export function parseBrowseItemSummary(raw: unknown): EbayWhitelistListing | null {
  const item = asRecord(raw);
  if (!item) return null;
  const listing_id = String(item.itemId ?? "").trim();
  const listing_title = String(item.title ?? "").trim();
  const price = gbpPriceFrom(item.price);
  if (!listing_id || !listing_title || price === null) return null;

  const image = asRecord(item.image);
  const thumbs = Array.isArray(item.thumbnailImages) ? item.thumbnailImages : [];
  const thumb0 = asRecord(thumbs[0]);
  const image_url = String(image?.imageUrl ?? thumb0?.imageUrl ?? "").trim() || null;
  const listing_url = String(item.itemWebUrl ?? "").trim() || null;
  const condition = String(item.condition ?? "").trim() || null;
  const categories = Array.isArray(item.categories) ? item.categories : [];
  const cat0 = asRecord(categories[0]);
  const category = String(cat0?.categoryName ?? "").trim() || null;

  return {
    listing_id,
    listing_title,
    price,
    condition,
    category,
    listing_url,
    image_url,
    date_sold: null,
  };
}

export function parseBrowseSearchResponse(json: unknown): EbayWhitelistListing[] {
  const root = asRecord(json);
  const items = Array.isArray(root?.itemSummaries) ? root.itemSummaries : [];
  const out: EbayWhitelistListing[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const parsed = parseBrowseItemSummary(raw);
    if (!parsed || seen.has(parsed.listing_id)) continue;
    seen.add(parsed.listing_id);
    out.push(parsed);
  }
  return out;
}

/** Parse one Marketplace Insights item sale. */
export function parseInsightsSale(raw: unknown): EbayWhitelistListing | null {
  const item = asRecord(raw);
  if (!item) return null;
  const listing_id = String(item.itemId ?? item.legacyItemId ?? "").trim();
  const listing_title = String(item.title ?? "").trim();
  const price = gbpPriceFrom(item.lastSoldPrice) ?? gbpPriceFrom(item.price);
  if (!listing_id || !listing_title || price === null) return null;

  const image = asRecord(item.image);
  const image_url = String(image?.imageUrl ?? "").trim() || null;
  const listing_url = String(item.itemWebUrl ?? item.itemHref ?? "").trim() || null;
  const condition = String(item.condition ?? "").trim() || null;
  const dateRaw = String(item.lastSoldDate ?? "").trim();
  const date_sold = dateRaw && Number.isFinite(Date.parse(dateRaw))
    ? new Date(dateRaw).toISOString()
    : null;

  return {
    listing_id,
    listing_title,
    price,
    condition,
    category: null,
    listing_url,
    image_url,
    date_sold,
  };
}

export function parseInsightsSearchResponse(json: unknown): EbayWhitelistListing[] {
  const root = asRecord(json);
  const items = Array.isArray(root?.itemSales) ? root.itemSales : [];
  const out: EbayWhitelistListing[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const parsed = parseInsightsSale(raw);
    if (!parsed || seen.has(parsed.listing_id)) continue;
    seen.add(parsed.listing_id);
    out.push(parsed);
  }
  return out;
}

function retryDelayMs(attempt: number, retryAfterHeader: string | null): number {
  if (retryAfterHeader) {
    const seconds = Number(retryAfterHeader);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(30_000, Math.max(250, seconds * 1000));
    }
    const when = Date.parse(retryAfterHeader);
    if (Number.isFinite(when)) {
      return Math.min(30_000, Math.max(250, when - Date.now()));
    }
  }
  return Math.min(16_000, 500 * 2 ** attempt);
}

async function defaultSleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function respectRateGap(deps: EbayFetchDeps): Promise<void> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const elapsed = now() - lastRequestAtMs;
  if (lastRequestAtMs > 0 && elapsed < MIN_GAP_MS) {
    await sleep(MIN_GAP_MS - elapsed);
  }
  lastRequestAtMs = now();
}

export async function fetchWithBackoff(
  url: string,
  init: RequestInit,
  deps: EbayFetchDeps = {},
): Promise<Response> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const sleep = deps.sleep ?? defaultSleep;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    await respectRateGap(deps);
    try {
      const res = await fetchImpl(url, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.status !== 429 && res.status < 500) return res;
      lastError = new Error(`HTTP ${res.status}`);
      if (attempt === MAX_ATTEMPTS - 1) return res;
      const wait = retryDelayMs(attempt, res.headers.get("Retry-After"));
      console.warn("[ebayWhitelist] backoff", res.status, "wait_ms", wait, "attempt", attempt + 1);
      await sleep(wait);
    } catch (e) {
      lastError = e instanceof Error ? e : new Error(String(e));
      if (attempt === MAX_ATTEMPTS - 1) throw lastError;
      const wait = retryDelayMs(attempt, null);
      console.warn("[ebayWhitelist] request retry", lastError.message, "wait_ms", wait);
      await sleep(wait);
    }
  }

  throw lastError ?? new Error("eBay request failed");
}

async function getAppToken(deps: EbayFetchDeps, insights: boolean): Promise<string | null> {
  if (
    cachedToken &&
    cachedToken.insights === insights &&
    Date.now() < cachedToken.expiresAtMs - 60_000
  ) {
    return cachedToken.value;
  }

  const env = deps.env ?? denoEnv();
  const { clientId, clientSecret } = ebayClientCredentials({
    get: (name) => env.get(name),
  });
  if (!clientId || !clientSecret) {
    console.error(
      "[ebayWhitelist] EBAY_CLIENT_ID/EBAY_CLIENT_SECRET (or EBAY_APP_ID/EBAY_CERT_ID) missing",
    );
    return null;
  }

  const host = ebayApiHost(env);
  const scope = insights ? `${OAUTH_SCOPE} ${INSIGHTS_SCOPE}` : OAUTH_SCOPE;
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    scope,
  });

  try {
    const res = await fetchWithBackoff(
      `${host}/identity/v1/oauth2/token`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
        },
        body,
      },
      deps,
    );
    const json = (await res.json()) as Record<string, unknown>;
    if (!res.ok || typeof json.access_token !== "string") {
      console.error("[ebayWhitelist] OAuth failed", res.status);
      return null;
    }
    const expiresInSec = typeof json.expires_in === "number" ? json.expires_in : 7200;
    cachedToken = {
      value: json.access_token,
      expiresAtMs: Date.now() + expiresInSec * 1000,
      insights,
    };
    return cachedToken.value;
  } catch (e) {
    console.error("[ebayWhitelist] OAuth request failed", e instanceof Error ? e.message : "unknown");
    return null;
  }
}

async function searchJson(
  path: string,
  keywords: string,
  deps: EbayFetchDeps,
  insights: boolean,
): Promise<unknown | null> {
  const token = await getAppToken(deps, insights);
  if (!token) return null;
  const env = deps.env ?? denoEnv();
  const host = ebayApiHost(env);
  const params = new URLSearchParams({
    q: keywords,
    limit: String(SEARCH_LIMIT),
  });
  if (!insights) {
    params.set("filter", "itemLocationCountry:GB,priceCurrency:GBP,buyingOptions:{FIXED_PRICE|AUCTION}");
  }
  const url = `${host}${path}?${params.toString()}`;
  const res = await fetchWithBackoff(
    url,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        "X-EBAY-C-MARKETPLACE-ID": EBAY_MARKETPLACE_ID,
        Accept: "application/json",
      },
    },
    deps,
  );
  const text = await res.text();
  if (!res.ok) {
    console.error("[ebayWhitelist] HTTP", res.status, path, text.slice(0, 240));
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    console.error("[ebayWhitelist] invalid JSON", path);
    return null;
  }
}

/** Active GB listings for a keyword search (Browse API). */
export async function fetchEbayActiveListingsForWhitelist(
  keywords: string,
  deps: EbayFetchDeps = {},
): Promise<EbayWhitelistListing[]> {
  const q = keywords.trim();
  if (!q) return [];
  const json = await searchJson(BROWSE_SEARCH_PATH, q, deps, false);
  if (!json) return [];
  const listings = parseBrowseSearchResponse(json);
  console.log("[ebayWhitelist] browse", JSON.stringify({ q: q.slice(0, 80), parsed: listings.length }));
  return listings;
}

/**
 * Sold history via Marketplace Insights. Callers must gate this behind
 * {@link marketplaceInsightsEnabled}; this function does not check the flag.
 */
export async function fetchEbaySoldInsightsForWhitelist(
  keywords: string,
  deps: EbayFetchDeps = {},
): Promise<EbayWhitelistListing[]> {
  const q = keywords.trim();
  if (!q) return [];
  const json = await searchJson(INSIGHTS_SEARCH_PATH, q, deps, true);
  if (!json) return [];
  const listings = parseInsightsSearchResponse(json);
  console.log("[ebayWhitelist] insights", JSON.stringify({ q: q.slice(0, 80), parsed: listings.length }));
  return listings;
}

/** Test helper: clear module token / gap state. */
export function resetEbayWhitelistFetchState(): void {
  cachedToken = null;
  lastRequestAtMs = 0;
}
