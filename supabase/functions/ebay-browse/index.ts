/**
 * eBay Browse API active-listing median for charity-shop resale.
 * Pre-owned adult clothing by default: up to 50 kept listings, kids' and BNWT filtered out.
 * Not a page scrape. Secrets: EBAY_CLIENT_ID and EBAY_CLIENT_SECRET.
 * Sandbox unless EBAY_ENV=production and EBAY_ALLOW_PRODUCTION=true.
 * Marketplace Insights (sold prices) is not called.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { browserPreflightResponse, jsonResponse } from "../_shared/cors.ts";
import { ebayClientCredentials, ebayRuntimeFromEnv, fetchEbayClientToken } from "../_shared/ebayAppToken.ts";
import {
  CHARITY_FETCH_BUDGET_MS,
  CHARITY_MAX_PAGES,
  CHARITY_PAGE_LIMIT,
  CHARITY_PAGE_TIMEOUT_MS,
  browseSearchParams,
  collectCharitySample,
  parseBrowseListing,
  quoteCharityBrowse,
  type BrowsePage,
} from "../_shared/charityEbayPricing.ts";

function denoEnv(): { get(name: string): string | undefined } {
  return { get: (name) => Deno.env.get(name) };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return browserPreflightResponse(req);
  const env = denoEnv();
  const runtime = ebayRuntimeFromEnv(env);
  const empty = {
    configured: false,
    mode: runtime.mode,
    median_gbp: null,
    low_gbp: null,
    high_gbp: null,
    active_asking_median_gbp: null,
    active_asking_low_gbp: null,
    active_asking_high_gbp: null,
    estimated_sold: false,
    asking_to_sold_rate: null,
    count: 0,
    scanned: 0,
    outliers_removed: 0,
  };

  const { clientId, clientSecret } = ebayClientCredentials(env);
  if (!clientId || !clientSecret) {
    return jsonResponse(req, {
      ...empty,
      note: "EBAY_CLIENT_ID and EBAY_CLIENT_SECRET are not set. No asking prices were fetched. eBay stays in the sandbox until EBAY_ENV=production and EBAY_ALLOW_PRODUCTION=true.",
    }, 200);
  }

  let query = "";
  try {
    const body = await req.json() as { query?: string };
    query = String(body.query ?? "").trim();
  } catch {
    return jsonResponse(req, { error: "Invalid JSON" }, 400);
  }
  if (query.length < 2) {
    return jsonResponse(req, { error: "query is required" }, 400);
  }

  const token = await fetchEbayClientToken({
    host: runtime.host,
    clientId,
    clientSecret,
  });
  if (!token) {
    return jsonResponse(req, {
      ...empty,
      configured: true,
      note: `eBay ${runtime.mode} token request failed. No prices invented.`,
    }, 200);
  }

  const started = Date.now();
  let failedStatus: number | null = null;
  const fetchPage = async (args: { offset: number; limit: number }): Promise<BrowsePage> => {
    const remaining = CHARITY_FETCH_BUDGET_MS - (Date.now() - started);
    if (remaining < 500) return { total: 0, items: [], seen: 0 };
    const params = browseSearchParams(query, args.offset, args.limit);
    try {
      const searchRes = await fetch(`${runtime.host}/buy/browse/v1/item_summary/search?${params}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "X-EBAY-C-MARKETPLACE-ID": "EBAY_GB",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(Math.min(CHARITY_PAGE_TIMEOUT_MS, remaining)),
      });
      if (!searchRes.ok) {
        failedStatus = searchRes.status;
        return { total: 0, items: [], seen: 0 };
      }
      const payload = await searchRes.json() as {
        total?: number;
        itemSummaries?: unknown[];
      };
      const summaries = payload.itemSummaries ?? [];
      const items = summaries
        .map((item) => parseBrowseListing(item))
        .filter((item): item is NonNullable<typeof item> => item != null);
      return {
        total: typeof payload.total === "number" ? payload.total : null,
        items,
        seen: summaries.length,
      };
    } catch {
      failedStatus = 0;
      return { total: 0, items: [], seen: 0 };
    }
  };

  const sample = await collectCharitySample(query, fetchPage, {
    pageLimit: CHARITY_PAGE_LIMIT,
    maxPages: CHARITY_MAX_PAGES,
  });
  if (sample.scanned === 0 && failedStatus != null) {
    return jsonResponse(req, {
      ...empty,
      configured: true,
      note: `eBay ${runtime.mode} Browse search failed${failedStatus ? ` (${failedStatus})` : ""}.`,
    }, 200);
  }

  const quote = quoteCharityBrowse({
    mode: runtime.mode,
    query,
    listings: sample.listings,
    scanned: sample.scanned,
  });
  return jsonResponse(req, { configured: true, mode: runtime.mode, ...quote }, 200);
});
