/**
 * Shopify order and product webhooks for auto-delist.
 * Gateway JWT is off (`verify_jwt = false`): Shopify cannot send a Supabase JWT.
 * Authenticity is `X-Shopify-Hmac-Sha256` (base64 HMAC-SHA256 of the raw body).
 *
 * URL: https://<project-ref>.supabase.co/functions/v1/shopify-webhook
 * Required Edge secret: SHOPIFY_WEBHOOK_SECRET (Shopify webhook signing secret). Never log or return it.
 * Optional: SHOPIFY_SHOP_DOMAIN, SHOPIFY_ADMIN_TOKEN (only the `configured` flag on a rejected call).
 *
 * Deploy: `supabase functions deploy shopify-webhook --no-verify-jwt`
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { handleShopifyWebhook } from "../_shared/shopifyWebhook.ts";

function shopConfigured(): boolean {
  const domain = (Deno.env.get("SHOPIFY_SHOP_DOMAIN") ?? "").trim();
  const token = (Deno.env.get("SHOPIFY_ADMIN_TOKEN") ?? "").trim();
  return Boolean(domain && token);
}

serve(async (req) => {
  const result = await handleShopifyWebhook(req, {
    secret: Deno.env.get("SHOPIFY_WEBHOOK_SECRET"),
    shopConfigured: shopConfigured(),
  });
  if (result.status === 204) return new Response(null, { status: 204 });
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { "Content-Type": "application/json" },
  });
});
