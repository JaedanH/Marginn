/**
 * Shopify Admin API. Official REST only.
 * Secrets: SHOPIFY_SHOP_DOMAIN, SHOPIFY_ADMIN_TOKEN, optional SHOPIFY_API_VERSION,
 * optional SHOPIFY_WEBHOOK_SECRET. Tokens are never returned or logged.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { browserPreflightResponse, jsonResponse } from "../_shared/cors.ts";

const DEFAULT_VERSION = "2024-10";

function config() {
  const domain = (Deno.env.get("SHOPIFY_SHOP_DOMAIN") ?? "").replace(/^https?:\/\//, "").replace(/\/$/, "");
  const token = Deno.env.get("SHOPIFY_ADMIN_TOKEN") ?? "";
  const version = Deno.env.get("SHOPIFY_API_VERSION") ?? DEFAULT_VERSION;
  return { domain, token, version, configured: Boolean(domain && token) };
}

function adminUrl(path: string): string {
  const { domain, version } = config();
  return `https://${domain}/admin/api/${version}${path}`;
}

function authHeaders(): HeadersInit {
  return {
    "X-Shopify-Access-Token": config().token,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
}

async function verifyWebhook(req: Request, raw: string): Promise<boolean> {
  const secret = Deno.env.get("SHOPIFY_WEBHOOK_SECRET") ?? "";
  const header = req.headers.get("X-Shopify-Hmac-Sha256") ?? "";
  if (!secret || !header) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw));
  const digest = btoa(String.fromCharCode(...new Uint8Array(signature)));
  return digest === header;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return browserPreflightResponse(req);
  const { configured } = config();

  if (req.method === "GET") {
    if (!configured) {
      return jsonResponse(req, {
        configured: false,
        published: false,
        ended: false,
        orders: [],
        note: "Shopify is not connected. Set SHOPIFY_SHOP_DOMAIN and SHOPIFY_ADMIN_TOKEN in Edge secrets. Nothing was published and nothing was scraped.",
      }, 200);
    }
    const shop = await fetch(adminUrl("/shop.json"), { headers: authHeaders() });
    return jsonResponse(req, {
      configured: shop.ok,
      published: false,
      ended: false,
      orders: [],
      note: shop.ok ? "Shopify Admin API accepted the shop token." : `Shopify shop check failed (${shop.status}).`,
    }, 200);
  }

  const raw = await req.text();
  const topic = req.headers.get("X-Shopify-Topic");
  if (topic) {
    const valid = await verifyWebhook(req, raw);
    if (!valid) {
      return jsonResponse(req, { configured, note: "Shopify webhook signature was not accepted." }, 401);
    }
    let payload: { id?: number; line_items?: Array<{ sku?: string }> } = {};
    try {
      payload = JSON.parse(raw);
    } catch {
      return jsonResponse(req, { note: "Shopify webhook body was not JSON." }, 400);
    }
    const orders = (payload.line_items ?? [])
      .filter((line) => line.sku && payload.id)
      .map((line) => ({ orderId: String(payload.id), sku: line.sku as string }));
    return jsonResponse(req, { configured: true, orders, note: "Shopify order webhook accepted." }, 200);
  }

  if (!configured) {
    return jsonResponse(req, {
      configured: false,
      published: false,
      ended: false,
      externalId: "",
      orders: [],
      note: "Shopify is not connected. Set SHOPIFY_SHOP_DOMAIN and SHOPIFY_ADMIN_TOKEN in Edge secrets. Nothing was published and nothing was scraped.",
    }, 200);
  }

  let body: { action?: string; title?: string; description?: string; priceGbp?: number; sku?: string; externalId?: string };
  try {
    body = JSON.parse(raw);
  } catch {
    return jsonResponse(req, { error: "Invalid JSON" }, 400);
  }

  if (body.action === "archive" || body.action === "end") {
    if (!body.externalId) {
      return jsonResponse(req, { configured: true, ended: false, note: "No Shopify product id to archive." }, 200);
    }
    const archived = await fetch(adminUrl(`/products/${encodeURIComponent(body.externalId)}.json`), {
      method: "PUT",
      headers: authHeaders(),
      body: JSON.stringify({ product: { id: Number(body.externalId), status: "archived" } }),
    });
    return jsonResponse(req, {
      configured: true,
      published: false,
      ended: archived.ok,
      orders: [],
      note: archived.ok ? "Shopify product archived." : `Shopify archive failed (${archived.status}). Nothing was scraped.`,
    }, 200);
  }

  if (body.action === "orders") {
    const ordersRes = await fetch(adminUrl("/orders.json?status=any&financial_status=paid&limit=50"), { headers: authHeaders() });
    if (!ordersRes.ok) {
      return jsonResponse(req, { configured: true, orders: [], note: `Shopify order sync failed (${ordersRes.status}).` }, 200);
    }
    const payload = await ordersRes.json() as { orders?: Array<{ id?: number; line_items?: Array<{ sku?: string }> }> };
    const orders = (payload.orders ?? []).flatMap((order) =>
      (order.line_items ?? [])
        .filter((line) => line.sku && order.id)
        .map((line) => ({ orderId: String(order.id), sku: line.sku as string }))
    );
    return jsonResponse(req, {
      configured: true,
      orders,
      note: orders.length === 0 ? "No paid Shopify orders with a SKU were returned." : "Paid Shopify orders were read from the Admin API.",
    }, 200);
  }

  const created = await fetch(adminUrl("/products.json"), {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      product: {
        title: body.title ?? "Charity item",
        body_html: body.description ?? "",
        status: "active",
        variants: [{ price: String(body.priceGbp ?? 0), sku: body.sku ?? "", inventory_management: null }],
      },
    }),
  });
  const createdBody = await created.json().catch(() => ({})) as { product?: { id?: number } };
  const externalId = createdBody.product?.id ? String(createdBody.product.id) : "";
  return jsonResponse(req, {
    configured: true,
    published: created.ok && Boolean(externalId),
    ended: false,
    externalId,
    orders: [],
    note: created.ok ? "Published on Shopify." : `Shopify product create failed (${created.status}). Nothing was scraped.`,
  }, 200);
});
