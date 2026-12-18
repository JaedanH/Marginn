/**
 * Shopify HTTPS webhook (orders / products). No Supabase JWT.
 * Auth is `X-Shopify-Hmac-Sha256` over the raw body with `SHOPIFY_WEBHOOK_SECRET`.
 */
import { verifyShopifyWebhookSignature } from "./shopifyHmac.ts";

export type EdgeJson = { status: number; body: Record<string, unknown> };

export type ShopifyWebhookOptions = {
  /** `SHOPIFY_WEBHOOK_SECRET`. Unset or blank rejects every call. */
  secret: string | undefined;
  /** Shop admin token is configured. Reported on a rejected signature only. */
  shopConfigured: boolean;
};

type OrderLine = { sku?: string };
type OrderPayload = { id?: number; line_items?: OrderLine[] };

function ordersFromPayload(payload: OrderPayload): Array<{ orderId: string; sku: string }> {
  return (payload.line_items ?? [])
    .filter((line) => line.sku && payload.id)
    .map((line) => ({ orderId: String(payload.id), sku: line.sku as string }));
}

/**
 * Accepts a signed Shopify webhook and returns order line SKUs when the body has them.
 * Product topics are acknowledged the same way; they only yield orders when `line_items` is present.
 */
export async function handleShopifyWebhook(req: Request, options: ShopifyWebhookOptions): Promise<EdgeJson> {
  if (req.method === "OPTIONS") return { status: 204, body: {} };
  if (req.method !== "POST") {
    return { status: 405, body: { note: "Method not allowed" } };
  }

  const raw = await req.text();
  const header = req.headers.get("X-Shopify-Hmac-Sha256");
  const valid = await verifyShopifyWebhookSignature(raw, header, options.secret);
  if (!valid) {
    return {
      status: 401,
      body: {
        configured: options.shopConfigured,
        note: "Shopify webhook signature was not accepted.",
      },
    };
  }

  let payload: OrderPayload = {};
  try {
    payload = JSON.parse(raw) as OrderPayload;
  } catch {
    return { status: 400, body: { note: "Shopify webhook body was not JSON." } };
  }

  return {
    status: 200,
    body: {
      configured: true,
      orders: ordersFromPayload(payload),
      note: "Shopify order webhook accepted.",
    },
  };
}
