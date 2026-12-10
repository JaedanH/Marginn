/**
 * eBay Browse API active-listing median. Not a page scrape.
 * Secrets: EBAY_CLIENT_ID and EBAY_CLIENT_SECRET (the app id and cert).
 * Sandbox unless EBAY_ENV=production and EBAY_ALLOW_PRODUCTION=true.
 * Marketplace Insights (sold prices) is not called.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { browserPreflightResponse, jsonResponse } from "../_shared/cors.ts";

function ebayRuntime(): { host: string; mode: "sandbox" | "production" } {
  const env = (Deno.env.get("EBAY_ENV") ?? "sandbox").toLowerCase();
  const production = env === "production" && Deno.env.get("EBAY_ALLOW_PRODUCTION") === "true";
  return {
    host: production ? "https://api.ebay.com" : "https://api.sandbox.ebay.com",
    mode: production ? "production" : "sandbox",
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return browserPreflightResponse(req);
  const runtime = ebayRuntime();

  const clientId = Deno.env.get("EBAY_CLIENT_ID") ?? Deno.env.get("EBAY_APP_ID") ?? "";
  const clientSecret = Deno.env.get("EBAY_CLIENT_SECRET") ?? Deno.env.get("EBAY_CERT_ID") ?? "";
  if (!clientId || !clientSecret) {
    return jsonResponse(req, {
      configured: false,
      mode: runtime.mode,
      median_gbp: null,
      count: 0,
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

  const tokenRes = await fetch(`${runtime.host}/identity/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials&scope=https://api.ebay.com/oauth/api_scope",
  });
  if (!tokenRes.ok) {
    return jsonResponse(req, {
      configured: true,
      mode: runtime.mode,
      median_gbp: null,
      count: 0,
      note: `eBay ${runtime.mode} token request failed (${tokenRes.status}). No prices invented.`,
    }, 200);
  }
  const token = await tokenRes.json() as { access_token?: string };
  if (!token.access_token) {
    return jsonResponse(req, { configured: true, mode: runtime.mode, median_gbp: null, count: 0, note: "eBay token missing" }, 200);
  }

  const params = new URLSearchParams({
    q: query,
    limit: "20",
    filter: "priceCurrency:GBP,buyingOptions:{FIXED_PRICE},conditions:{USED|USED_EXCELLENT|USED_GOOD|USED_VERY_GOOD}",
  });
  const searchRes = await fetch(`${runtime.host}/buy/browse/v1/item_summary/search?${params}`, {
    headers: {
      Authorization: `Bearer ${token.access_token}`,
      "X-EBAY-C-MARKETPLACE-ID": "EBAY_GB",
    },
  });
  if (!searchRes.ok) {
    return jsonResponse(req, {
      configured: true,
      mode: runtime.mode,
      median_gbp: null,
      count: 0,
      note: `eBay ${runtime.mode} Browse search failed (${searchRes.status}).`,
    }, 200);
  }
  const payload = await searchRes.json() as {
    itemSummaries?: Array<{ price?: { value?: string } }>;
  };
  const prices = (payload.itemSummaries ?? [])
    .map((item) => Number(item.price?.value))
    .filter((price) => Number.isFinite(price) && price > 0)
    .sort((a, b) => a - b);
  const mid = Math.floor(prices.length / 2);
  const median = prices.length === 0
    ? null
    : prices.length % 2 === 1
      ? prices[mid]
      : Math.round((prices[mid - 1] + prices[mid]) / 2);
  return jsonResponse(req, {
    configured: true,
    mode: runtime.mode,
    median_gbp: median,
    count: prices.length,
    note: runtime.mode === "sandbox"
      ? "Median of eBay Browse active asking prices on the sandbox. Not sold prices. Live Browse stays off unless EBAY_ENV=production and EBAY_ALLOW_PRODUCTION=true."
      : "Median of eBay Browse active asking prices on EBAY_GB. Not sold prices.",
  }, 200);
});
