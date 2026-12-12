/**
 * eBay Sell API (Inventory + Offer publish) and Fulfillment withdraw.
 * Sandbox unless EBAY_ENV=production AND EBAY_ALLOW_PRODUCTION=true.
 * Does not scrape eBay pages.
 *
 * Shop OAuth is not completed in this function until EBAY_REFRESH_TOKEN is set
 * for a sandbox user. Without it, the call returns published: false.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { browserPreflightResponse, jsonResponse } from "../_shared/cors.ts";

const SCOPES = [
  "https://api.ebay.com/oauth/api_scope/sell.inventory",
  "https://api.ebay.com/oauth/api_scope/sell.account",
  "https://api.ebay.com/oauth/api_scope/sell.fulfillment",
].join(" ");

function sandbox(): boolean {
  const env = (Deno.env.get("EBAY_ENV") ?? "sandbox").toLowerCase();
  if (env === "production" && Deno.env.get("EBAY_ALLOW_PRODUCTION") === "true") return false;
  return true;
}

function apiHost(isSandbox: boolean): string {
  return isSandbox ? "https://api.sandbox.ebay.com" : "https://api.ebay.com";
}

serve(async (req) => {
  if (req.method === "OPTIONS") return browserPreflightResponse(req);
  const isSandbox = sandbox();
  const clientId = Deno.env.get("EBAY_CLIENT_ID") ?? Deno.env.get("EBAY_APP_ID") ?? "";
  const clientSecret = Deno.env.get("EBAY_CLIENT_SECRET") ?? Deno.env.get("EBAY_CERT_ID") ?? "";
  const refresh = Deno.env.get("EBAY_REFRESH_TOKEN") ?? "";
  const ruName = Deno.env.get("EBAY_RUNAME") ?? "";

  if (req.method === "GET") {
    const authHost = isSandbox ? "https://auth.sandbox.ebay.com" : "https://auth.ebay.com";
    const redirect = Deno.env.get("EBAY_REDIRECT_URI") ?? "";
    const url = clientId && ruName
      ? `${authHost}/oauth2/authorize?client_id=${encodeURIComponent(clientId)}&response_type=code&redirect_uri=${encodeURIComponent(ruName)}&scope=${encodeURIComponent(SCOPES)}`
      : "";
    return jsonResponse(req, {
      mode: isSandbox ? "sandbox" : "production",
      configured: Boolean(clientId && clientSecret),
      authorizeUrl: url,
      redirectUri: redirect || ruName,
      scopes: SCOPES.split(" "),
      note: "Register the RuName redirect in the eBay developer portal. Sandbox is the default.",
    }, 200);
  }

  if (!clientId || !clientSecret || !refresh) {
    return jsonResponse(req, {
      mode: isSandbox ? "sandbox" : "production",
      published: false,
      listingId: "",
      note: "eBay sandbox is not connected. Set EBAY_CLIENT_ID, EBAY_CLIENT_SECRET and a sandbox EBAY_REFRESH_TOKEN. Nothing was published and nothing was scraped.",
    }, 200);
  }

  const tokenRes = await fetch(`${apiHost(isSandbox)}/identity/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refresh)}&scope=${encodeURIComponent(SCOPES)}`,
  });
  if (!tokenRes.ok) {
    return jsonResponse(req, {
      mode: isSandbox ? "sandbox" : "production",
      published: false,
      listingId: "",
      note: `eBay token refresh failed (${tokenRes.status}). Listing was not published.`,
    }, 200);
  }
  const token = await tokenRes.json() as { access_token?: string };
  if (!token.access_token) {
    return jsonResponse(req, { mode: "sandbox", published: false, listingId: "", note: "No access token." }, 200);
  }

  let body: { action?: string; title?: string; description?: string; priceGbp?: number; offerId?: string };
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { error: "Invalid JSON" }, 400);
  }

  const host = apiHost(isSandbox);
  const auth = { Authorization: `Bearer ${token.access_token}`, "Content-Type": "application/json", "Content-Language": "en-GB" };

  if (body.action === "withdraw" && body.offerId) {
    const withdrawn = await fetch(`${host}/sell/inventory/v1/offer/${body.offerId}/withdraw`, { method: "POST", headers: auth });
    return jsonResponse(req, {
      mode: isSandbox ? "sandbox" : "production",
      published: false,
      listingId: "",
      note: withdrawn.ok ? "Offer withdrawn on eBay." : `Withdraw failed (${withdrawn.status}).`,
    }, 200);
  }

  const sku = `marginn-${crypto.randomUUID()}`;
  const item = await fetch(`${host}/sell/inventory/v1/inventory_item/${sku}`, {
    method: "PUT",
    headers: auth,
    body: JSON.stringify({
      availability: { shipToLocationAvailability: { quantity: 1 } },
      condition: "USED_GOOD",
      product: { title: body.title ?? "Charity item", description: body.description ?? "" },
    }),
  });
  if (!item.ok) {
    return jsonResponse(req, { mode: "sandbox", published: false, listingId: "", note: `Inventory item failed (${item.status}).` }, 200);
  }
  const offer = await fetch(`${host}/sell/inventory/v1/offer`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      sku,
      marketplaceId: "EBAY_GB",
      format: "FIXED_PRICE",
      listingDescription: body.description ?? "",
      availableQuantity: 1,
      pricingSummary: { price: { value: String(body.priceGbp ?? 0), currency: "GBP" } },
      categoryId: "11450",
    }),
  });
  const offerBody = await offer.json() as { offerId?: string };
  if (!offer.ok || !offerBody.offerId) {
    return jsonResponse(req, { mode: "sandbox", published: false, listingId: "", note: `Offer create failed (${offer.status}).` }, 200);
  }
  const published = await fetch(`${host}/sell/inventory/v1/offer/${offerBody.offerId}/publish`, { method: "POST", headers: auth });
  const publishedBody = await published.json() as { listingId?: string };
  return jsonResponse(req, {
    mode: isSandbox ? "sandbox" : "production",
    published: published.ok,
    listingId: publishedBody.listingId ?? "",
    offerId: offerBody.offerId,
    note: published.ok ? "Published on eBay sandbox." : `Publish failed (${published.status}). Marginn listing can still exist.`,
  }, 200);
});
