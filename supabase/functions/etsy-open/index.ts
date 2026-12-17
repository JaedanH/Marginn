/**
 * Etsy Open API v3. Official API only.
 * Secrets: ETSY_CLIENT_ID, ETSY_SHARED_SECRET, ETSY_REFRESH_TOKEN, ETSY_SHOP_ID,
 * optional ETSY_TAXONOMY_ID. The shared secret is never returned or logged.
 * OAuth token endpoint: https://api.etsy.com/v3/public/oauth/token
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { browserPreflightResponse, jsonResponse } from "../_shared/cors.ts";

const API = "https://openapi.etsy.com/v3/application";

function config() {
  const clientId = Deno.env.get("ETSY_CLIENT_ID") ?? "";
  const shared = Deno.env.get("ETSY_SHARED_SECRET") ?? "";
  const refresh = Deno.env.get("ETSY_REFRESH_TOKEN") ?? "";
  const shopId = Deno.env.get("ETSY_SHOP_ID") ?? "";
  const redirect = Deno.env.get("ETSY_REDIRECT_URI") ?? "";
  const taxonomyId = Deno.env.get("ETSY_TAXONOMY_ID") ?? "";
  return {
    clientId,
    shared,
    refresh,
    shopId,
    redirect,
    taxonomyId,
    configured: Boolean(clientId && refresh && shopId),
  };
}

async function accessToken(): Promise<string | null> {
  const { clientId, shared, refresh } = config();
  if (!clientId || !refresh) return null;
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: clientId,
    refresh_token: refresh,
  });
  const response = await fetch("https://api.etsy.com/v3/public/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) return null;
  const json = await response.json() as { access_token?: string };
  return json.access_token ?? null;
}

function apiKey(): string {
  const { clientId, shared } = config();
  return shared ? `${clientId}:${shared}` : clientId;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return browserPreflightResponse(req);
  const current = config();

  if (req.method === "GET") {
    const authorizeUrl = current.clientId
      ? `https://www.etsy.com/oauth/connect?response_type=code&client_id=${encodeURIComponent(current.clientId)}&redirect_uri=${encodeURIComponent(current.redirect)}&scope=${encodeURIComponent("listings_w listings_r transactions_r shops_r")}`
      : "";
    return jsonResponse(req, {
      configured: current.configured,
      authorizeUrl,
      shopId: current.shopId,
      note: current.configured
        ? "Etsy refresh token is set. The shared secret stays on the server."
        : "Etsy is not connected. Set ETSY_CLIENT_ID, ETSY_REFRESH_TOKEN and ETSY_SHOP_ID. Nothing was published and nothing was scraped.",
    }, 200);
  }

  if (!current.configured) {
    return jsonResponse(req, {
      configured: false,
      published: false,
      ended: false,
      externalId: "",
      orders: [],
      note: "Etsy is not connected. Set ETSY_CLIENT_ID, ETSY_REFRESH_TOKEN and ETSY_SHOP_ID. Nothing was published and nothing was scraped.",
    }, 200);
  }

  let body: { action?: string; title?: string; description?: string; priceGbp?: number; sku?: string; externalId?: string };
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { error: "Invalid JSON" }, 400);
  }

  const token = await accessToken();
  if (!token) {
    return jsonResponse(req, {
      configured: false,
      published: false,
      ended: false,
      orders: [],
      note: "Etsy token refresh failed. The listing was not changed.",
    }, 200);
  }
  const headers = {
    Authorization: `Bearer ${token}`,
    "x-api-key": apiKey(),
    "Content-Type": "application/json",
  };

  if (body.action === "deactivate" || body.action === "end") {
    if (!body.externalId) {
      return jsonResponse(req, { configured: true, ended: false, note: "No Etsy listing id to deactivate." }, 200);
    }
    const ended = await fetch(`${API}/shops/${current.shopId}/listings/${encodeURIComponent(body.externalId)}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ state: "inactive" }),
    });
    return jsonResponse(req, {
      configured: true,
      published: false,
      ended: ended.ok,
      orders: [],
      note: ended.ok ? "Etsy listing deactivated." : `Etsy deactivate failed (${ended.status}). Nothing was scraped.`,
    }, 200);
  }

  if (body.action === "orders") {
    const receipts = await fetch(`${API}/shops/${current.shopId}/receipts?limit=25&was_paid=true`, { headers });
    if (!receipts.ok) {
      return jsonResponse(req, { configured: true, orders: [], note: `Etsy receipt sync failed (${receipts.status}).` }, 200);
    }
    const payload = await receipts.json() as { results?: Array<{ receipt_id?: number; transactions?: Array<{ sku?: string }> }> };
    const orders = (payload.results ?? []).flatMap((receipt) =>
      (receipt.transactions ?? [])
        .filter((line) => line.sku && receipt.receipt_id)
        .map((line) => ({ orderId: String(receipt.receipt_id), sku: line.sku as string }))
    );
    return jsonResponse(req, {
      configured: true,
      orders,
      note: orders.length === 0 ? "No paid Etsy receipts with a SKU were returned." : "Paid Etsy receipts were read from the Open API.",
    }, 200);
  }

  if (body.action === "update" && body.externalId) {
    const updated = await fetch(`${API}/shops/${current.shopId}/listings/${encodeURIComponent(body.externalId)}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        title: body.title,
        description: body.description,
        price: body.priceGbp,
      }),
    });
    return jsonResponse(req, {
      configured: true,
      published: updated.ok,
      externalId: body.externalId,
      note: updated.ok ? "Etsy listing updated." : `Etsy update failed (${updated.status}).`,
    }, 200);
  }

  if (!current.taxonomyId) {
    return jsonResponse(req, {
      configured: true,
      published: false,
      externalId: "",
      note: "Set ETSY_TAXONOMY_ID to an Etsy taxonomy id before creating a listing. Nothing was published.",
    }, 200);
  }

  const created = await fetch(`${API}/shops/${current.shopId}/listings`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      quantity: 1,
      title: body.title ?? "Charity item",
      description: body.description ?? body.title ?? "Charity item",
      price: body.priceGbp ?? 0,
      who_made: "someone_else",
      when_made: "2020_2024",
      taxonomy_id: Number(current.taxonomyId),
      type: "physical",
      sku: body.sku ?? "",
    }),
  });
  const createdBody = await created.json().catch(() => ({})) as { listing_id?: number };
  const externalId = createdBody.listing_id ? String(createdBody.listing_id) : "";
  return jsonResponse(req, {
    configured: true,
    published: created.ok && Boolean(externalId),
    ended: false,
    externalId,
    orders: [],
    note: created.ok ? "Created on Etsy." : `Etsy listing create failed (${created.status}). Nothing was scraped.`,
  }, 200);
});
