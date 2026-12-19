/**
 * Weekly item_whitelist builder — official eBay Browse asking prices plus
 * Marginn's own sold data. Marketplace Insights (sold) runs only when
 * EBAY_MARKETPLACE_INSIGHTS_ENABLED is true.
 *
 * Secrets: EBAY_CLIENT_ID + EBAY_CLIENT_SECRET (EBAY_APP_ID + EBAY_CERT_ID still work),
 * SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 * Optional: BUILD_WHITELIST_SECRET (cron/manual invoke without JWT)
 * Optional: EBAY_MARKETPLACE_INSIGHTS_ENABLED (default off)
 *
 * Deploy: `supabase functions deploy build-whitelist`
 *
 * Scheduling: `supabase/migrations/20261219170100_build_whitelist_cron.sql`
 * Vault secrets: `project_url`, `build_whitelist_secret`
 *
 * POST body (all optional):
 * `{ "brand_offset": 0, "brand_limit": 4, "chain": true }`
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  fetchEbayActiveListingsForWhitelist,
  fetchEbaySoldInsightsForWhitelist,
  marketplaceInsightsEnabled,
  type EbayWhitelistListing,
} from "../_shared/ebayWhitelistFetch.ts";
import { logEdgeSecretsAtStartup } from "../_shared/edgeSecrets.ts";
import { itemTypeFromTitle } from "../_shared/itemTypeFromTitle.ts";
import { buildMarginnWhitelistRows } from "../_shared/marginnSoldWhitelist.ts";
import { withRequestLog, type RequestLogHandle } from "../_shared/requestLog.ts";
import {
  ebayBrandItemKeywords,
  WHITELIST_BRANDS,
  WHITELIST_ITEM_TYPES,
} from "../_shared/whitelistBrands.ts";
import { computePriceStats, type PriceStats } from "../_shared/whitelistStats.ts";

const JSON_HEADERS = { "Content-Type": "application/json" };
const DEFAULT_BRAND_LIMIT = 4;
const MIN_SAMPLE = 3;

type WhitelistSource = "ebay" | "ebay_sold" | "marginn";

type WhitelistUpsertRow = {
  brand: string;
  item_type: string;
  source: WhitelistSource;
  platform: string;
  sample_size: number;
  median_price: number;
  p25: number;
  p75: number;
  trimmed_mean: number;
  price: number;
  listing_id: string;
  listing_title: string;
  date_scraped: string;
  updated_at: string;
};

type BuildBody = {
  brand_offset?: number;
  brand_limit?: number;
  chain?: boolean;
};

function parseBody(raw: unknown): BuildBody {
  if (!raw || typeof raw !== "object") return {};
  const o = raw as Record<string, unknown>;
  const brand_offset = typeof o.brand_offset === "number" && o.brand_offset >= 0
    ? Math.floor(o.brand_offset)
    : undefined;
  const brand_limit = typeof o.brand_limit === "number" && o.brand_limit > 0
    ? Math.min(WHITELIST_BRANDS.length, Math.floor(o.brand_limit))
    : undefined;
  const chain = o.chain === true;
  return { brand_offset, brand_limit, chain };
}

function authorize(req: Request): boolean {
  const cronSecret = (Deno.env.get("BUILD_WHITELIST_SECRET") ?? "").trim();
  if (cronSecret) {
    const hdr = (req.headers.get("X-Build-Whitelist-Secret") ??
      req.headers.get("x-build-whitelist-secret") ?? "").trim();
    if (hdr === cronSecret) return true;
  }
  const auth = (req.headers.get("Authorization") ?? "").trim();
  const serviceKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();
  if (serviceKey && auth === `Bearer ${serviceKey}`) return true;
  return false;
}

function statsToRow(
  brand: string,
  itemType: string,
  source: WhitelistSource,
  stats: PriceStats,
  nowIso: string,
): WhitelistUpsertRow {
  return {
    brand,
    item_type: itemType,
    source,
    platform: source === "marginn" ? "marginn" : "ebay",
    sample_size: stats.count,
    median_price: stats.median,
    p25: stats.p25,
    p75: stats.p75,
    trimmed_mean: stats.trimmed,
    price: stats.median,
    listing_id: `${source}:${brand}:${itemType}`,
    listing_title: `${brand} ${itemType} (${source})`,
    date_scraped: nowIso,
    updated_at: nowIso,
  };
}

function groupListingPrices(listings: EbayWhitelistListing[]): Map<string, number[]> {
  const groups = new Map<string, number[]>();
  for (const listing of listings) {
    const itemType = itemTypeFromTitle(listing.listing_title);
    const list = groups.get(itemType) ?? [];
    list.push(listing.price);
    groups.set(itemType, list);
    const all = groups.get("all") ?? [];
    all.push(listing.price);
    groups.set("all", all);
  }
  return groups;
}

async function upsertRows(
  supabase: ReturnType<typeof createClient>,
  rows: WhitelistUpsertRow[],
): Promise<number> {
  if (rows.length === 0) return 0;
  const { error } = await supabase.from("item_whitelist").upsert(rows, {
    onConflict: "brand,item_type,source",
  });
  if (error) {
    console.error("[build-whitelist] upsert error", error.code, error.message);
    return 0;
  }
  return rows.length;
}

async function collectEbayRowsForBrand(
  brand: string,
  source: "ebay" | "ebay_sold",
  fetchListings: (keywords: string) => Promise<EbayWhitelistListing[]>,
  nowIso: string,
): Promise<WhitelistUpsertRow[]> {
  const rows: WhitelistUpsertRow[] = [];
  const brandListings: EbayWhitelistListing[] = [];

  for (const item of WHITELIST_ITEM_TYPES) {
    const keywords = ebayBrandItemKeywords(brand, item.keywords);
    const listings = await fetchListings(keywords);
    brandListings.push(...listings);
    const typed = listings.filter((l) => {
      const detected = itemTypeFromTitle(l.listing_title);
      return detected === item.type || detected === "unknown";
    });
    const prices = (typed.length >= MIN_SAMPLE ? typed : listings).map((l) => l.price);
    const stats = computePriceStats(prices);
    if (stats && stats.count >= MIN_SAMPLE) {
      rows.push(statsToRow(brand, item.type, source, stats, nowIso));
    }
  }

  const grouped = groupListingPrices(brandListings);
  for (const [itemType, prices] of grouped) {
    if (itemType === "unknown") continue;
    if (rows.some((r) => r.item_type === itemType)) continue;
    const stats = computePriceStats(prices);
    if (stats && stats.count >= MIN_SAMPLE) {
      rows.push(statsToRow(brand, itemType, source, stats, nowIso));
    }
  }

  return rows;
}

async function processBrand(
  supabase: ReturnType<typeof createClient>,
  brand: string,
): Promise<{ upserted: number; errors: string[] }> {
  const nowIso = new Date().toISOString();
  const errors: string[] = [];
  let upserted = 0;

  console.log("[build-whitelist] brand start", brand);

  try {
    const ebayRows = await collectEbayRowsForBrand(
      brand,
      "ebay",
      fetchEbayActiveListingsForWhitelist,
      nowIso,
    );
    upserted += await upsertRows(supabase, ebayRows);
    console.log("[build-whitelist] ebay", brand, { upserted: ebayRows.length });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    errors.push(`ebay:${msg}`);
    console.error("[build-whitelist] ebay failed", brand, msg);
  }

  if (marketplaceInsightsEnabled()) {
    try {
      const soldRows = await collectEbayRowsForBrand(
        brand,
        "ebay_sold",
        fetchEbaySoldInsightsForWhitelist,
        nowIso,
      );
      upserted += await upsertRows(supabase, soldRows);
      console.log("[build-whitelist] ebay_sold", brand, { upserted: soldRows.length });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push(`ebay_sold:${msg}`);
      console.error("[build-whitelist] insights failed", brand, msg);
    }
  }

  console.log("[build-whitelist] brand done", brand, { upserted, errors: errors.length });
  return { upserted, errors };
}

function chainNextInvocation(body: BuildBody, nextOffset: number): void {
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").trim();
  const serviceKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();
  if (!supabaseUrl || !serviceKey) {
    console.warn("[build-whitelist] chain skipped — missing SUPABASE_URL or service role");
    return;
  }

  const payload = {
    brand_offset: nextOffset,
    brand_limit: body.brand_limit ?? DEFAULT_BRAND_LIMIT,
    chain: true,
  };

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${serviceKey}`,
  };
  const cronSecret = (Deno.env.get("BUILD_WHITELIST_SECRET") ?? "").trim();
  if (cronSecret) headers["X-Build-Whitelist-Secret"] = cronSecret;

  const chainPromise = fetch(`${supabaseUrl}/functions/v1/build-whitelist`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  }).then((res) => {
    console.log("[build-whitelist] chained invocation", res.status, "offset", nextOffset);
  }).catch((e) => {
    console.error("[build-whitelist] chain failed", e instanceof Error ? e.message : String(e));
  });

  const er = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (er?.waitUntil) {
    er.waitUntil(chainPromise);
  }
}

serve(
  withRequestLog("build-whitelist", async (req, log: RequestLogHandle) => {
    logEdgeSecretsAtStartup("build-whitelist");

    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204 });
    }

    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: JSON_HEADERS,
      });
    }

    if (!authorize(req)) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: JSON_HEADERS,
      });
    }

    const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").trim();
    const serviceKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();
    if (!supabaseUrl || !serviceKey) {
      log.setDetail("missing supabase env");
      return new Response(JSON.stringify({ error: "Server not configured" }), {
        status: 503,
        headers: JSON_HEADERS,
      });
    }

    let body: BuildBody = {};
    try {
      const text = await req.text();
      if (text.trim()) body = parseBody(JSON.parse(text));
    } catch {
      return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
        status: 400,
        headers: JSON_HEADERS,
      });
    }

    const brandOffset = body.brand_offset ?? 0;
    const brandLimit = body.brand_limit ?? DEFAULT_BRAND_LIMIT;
    const brandsSlice = WHITELIST_BRANDS.slice(brandOffset, brandOffset + brandLimit);

    if (brandsSlice.length === 0) {
      log.setDetail("no brands in range");
      return new Response(
        JSON.stringify({
          ok: true,
          message: "No brands in range",
          brand_offset: brandOffset,
          total_brands: WHITELIST_BRANDS.length,
        }),
        { status: 200, headers: JSON_HEADERS },
      );
    }

    log.setDetail(`brands ${brandOffset}+${brandsSlice.length}`);

    const supabase = createClient(supabaseUrl, serviceKey);
    const perBrand: Record<string, { upserted: number; errors: string[] }> = {};
    let totalUpserted = 0;

    for (const brand of brandsSlice) {
      const result = await processBrand(supabase, brand);
      perBrand[brand] = result;
      totalUpserted += result.upserted;
    }

    let marginnUpserted = 0;
    const marginnErrors: string[] = [];
    if (brandOffset === 0) {
      try {
        const nowIso = new Date().toISOString();
        const marginnRows = await buildMarginnWhitelistRows(supabase);
        const payload = marginnRows.map((row) =>
          statsToRow(row.brand, row.item_type, "marginn", row.stats, nowIso)
        );
        marginnUpserted = await upsertRows(supabase, payload);
        totalUpserted += marginnUpserted;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        marginnErrors.push(msg);
        console.error("[build-whitelist] marginn sold failed", msg);
      }
    }

    const nextOffset = brandOffset + brandsSlice.length;
    const hasMore = nextOffset < WHITELIST_BRANDS.length;
    if (body.chain && hasMore) {
      chainNextInvocation(body, nextOffset);
    }

    const summary = {
      ok: true,
      brand_offset: brandOffset,
      brand_limit: brandLimit,
      brands_processed: brandsSlice,
      total_brands: WHITELIST_BRANDS.length,
      next_brand_offset: hasMore ? nextOffset : null,
      chained: Boolean(body.chain && hasMore),
      total_upserted: totalUpserted,
      marginn_upserted: marginnUpserted,
      marginn_errors: marginnErrors,
      insights_enabled: marketplaceInsightsEnabled(),
      per_brand: perBrand,
      sources: marketplaceInsightsEnabled() ? ["ebay", "ebay_sold", "marginn"] : ["ebay", "marginn"],
    };

    console.log("[build-whitelist] run complete", JSON.stringify({
      total_upserted: totalUpserted,
      brands: brandsSlice.length,
      chained: summary.chained,
    }));

    return new Response(JSON.stringify(summary), {
      status: 200,
      headers: JSON_HEADERS,
    });
  }),
);
