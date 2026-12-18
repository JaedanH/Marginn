/**
 * Shopify Admin API actions (publish, archive, paid-order read, shop check).
 * The gateway JWT check may be off. Every action requires a Supabase user JWT,
 * resolved by `lookupUser` (Auth `getUser` in the edge function).
 */
import type { EdgeJson } from "./shopifyWebhook.ts";

export type ShopifyAdminConfig = {
  domain: string;
  token: string;
  version: string;
  configured: boolean;
};

export type ShopifyUser = { id: string };

export type ShopifyAdminOptions = {
  config: ShopifyAdminConfig;
  lookupUser: (jwt: string) => Promise<ShopifyUser | null>;
  fetchImpl?: typeof fetch;
};

const NOT_CONNECTED =
  "Shopify is not connected. Set SHOPIFY_SHOP_DOMAIN and SHOPIFY_ADMIN_TOKEN in Edge secrets. Nothing was published and nothing was scraped.";

export function bearerJwt(req: Request): string | null {
  const header = (req.headers.get("Authorization") ?? req.headers.get("authorization") ?? "").trim();
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match?.[1] ?? null;
}

function adminUrl(config: ShopifyAdminConfig, path: string): string {
  return `https://${config.domain}/admin/api/${config.version}${path}`;
}

function authHeaders(config: ShopifyAdminConfig): HeadersInit {
  return {
    "X-Shopify-Access-Token": config.token,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
}

export async function handleShopifyAdmin(req: Request, options: ShopifyAdminOptions): Promise<EdgeJson> {
  if (req.method === "OPTIONS") return { status: 204, body: {} };

  const jwt = bearerJwt(req);
  if (!jwt) return { status: 401, body: { error: "Unauthorized" } };
  const user = await options.lookupUser(jwt);
  if (!user?.id) return { status: 401, body: { error: "Invalid session" } };

  const { config } = options;
  const fetchImpl = options.fetchImpl ?? fetch;

  if (req.method === "GET") {
    if (!config.configured) {
      return {
        status: 200,
        body: {
          configured: false,
          published: false,
          ended: false,
          orders: [],
          note: NOT_CONNECTED,
        },
      };
    }
    const shop = await fetchImpl(adminUrl(config, "/shop.json"), { headers: authHeaders(config) });
    return {
      status: 200,
      body: {
        configured: shop.ok,
        published: false,
        ended: false,
        orders: [],
        note: shop.ok ? "Shopify Admin API accepted the shop token." : `Shopify shop check failed (${shop.status}).`,
      },
    };
  }

  if (!config.configured) {
    return {
      status: 200,
      body: {
        configured: false,
        published: false,
        ended: false,
        externalId: "",
        orders: [],
        note: NOT_CONNECTED,
      },
    };
  }

  const raw = await req.text();
  let body: { action?: string; title?: string; description?: string; priceGbp?: number; sku?: string; externalId?: string };
  try {
    body = JSON.parse(raw);
  } catch {
    return { status: 400, body: { error: "Invalid JSON" } };
  }

  if (body.action === "archive" || body.action === "end") {
    if (!body.externalId) {
      return { status: 200, body: { configured: true, ended: false, note: "No Shopify product id to archive." } };
    }
    const archived = await fetchImpl(adminUrl(config, `/products/${encodeURIComponent(body.externalId)}.json`), {
      method: "PUT",
      headers: authHeaders(config),
      body: JSON.stringify({ product: { id: Number(body.externalId), status: "archived" } }),
    });
    return {
      status: 200,
      body: {
        configured: true,
        published: false,
        ended: archived.ok,
        orders: [],
        note: archived.ok ? "Shopify product archived." : `Shopify archive failed (${archived.status}). Nothing was scraped.`,
      },
    };
  }

  if (body.action === "orders") {
    const ordersRes = await fetchImpl(adminUrl(config, "/orders.json?status=any&financial_status=paid&limit=50"), {
      headers: authHeaders(config),
    });
    if (!ordersRes.ok) {
      return { status: 200, body: { configured: true, orders: [], note: `Shopify order sync failed (${ordersRes.status}).` } };
    }
    const payload = await ordersRes.json() as { orders?: Array<{ id?: number; line_items?: Array<{ sku?: string }> }> };
    const orders = (payload.orders ?? []).flatMap((order) =>
      (order.line_items ?? [])
        .filter((line) => line.sku && order.id)
        .map((line) => ({ orderId: String(order.id), sku: line.sku as string }))
    );
    return {
      status: 200,
      body: {
        configured: true,
        orders,
        note: orders.length === 0
          ? "No paid Shopify orders with a SKU were returned."
          : "Paid Shopify orders were read from the Admin API.",
      },
    };
  }

  const created = await fetchImpl(adminUrl(config, "/products.json"), {
    method: "POST",
    headers: authHeaders(config),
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
  return {
    status: 200,
    body: {
      configured: true,
      published: created.ok && Boolean(externalId),
      ended: false,
      externalId,
      orders: [],
      note: created.ok ? "Published on Shopify." : `Shopify product create failed (${created.status}). Nothing was scraped.`,
    },
  };
}
