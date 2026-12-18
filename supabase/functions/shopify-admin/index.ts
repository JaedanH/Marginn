/**
 * Shopify Admin API. Official REST only. Called by the signed-in app.
 * Gateway JWT stays on (`verify_jwt = true`). The function also validates the
 * Supabase user JWT, so admin stays closed if that gateway check is deployed off.
 *
 * Secrets: SHOPIFY_SHOP_DOMAIN, SHOPIFY_ADMIN_TOKEN, optional SHOPIFY_API_VERSION,
 * SUPABASE_URL, SUPABASE_ANON_KEY (user JWT via Auth getUser).
 * Tokens are never returned or logged.
 *
 * Order and product webhooks belong on `shopify-webhook`, not here.
 * Deploy: `supabase functions deploy shopify-admin` (do not pass --no-verify-jwt).
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { browserPreflightResponse, jsonResponse } from "../_shared/cors.ts";
import { handleShopifyAdmin, type ShopifyAdminConfig, type ShopifyUser } from "../_shared/shopifyAdmin.ts";

const DEFAULT_VERSION = "2024-10";

function config(): ShopifyAdminConfig {
  const domain = (Deno.env.get("SHOPIFY_SHOP_DOMAIN") ?? "").replace(/^https?:\/\//, "").replace(/\/$/, "");
  const token = Deno.env.get("SHOPIFY_ADMIN_TOKEN") ?? "";
  const version = Deno.env.get("SHOPIFY_API_VERSION") ?? DEFAULT_VERSION;
  return { domain, token, version, configured: Boolean(domain && token) };
}

/** Validates the bearer token with Supabase Auth. Fail closed when Auth is unset or rejects it. */
async function lookupUser(jwt: string): Promise<ShopifyUser | null> {
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").trim();
  const anonKey = (Deno.env.get("SUPABASE_ANON_KEY") ?? "").trim();
  if (!supabaseUrl || !anonKey) return null;
  try {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error } = await userClient.auth.getUser(jwt);
    if (error || !user?.id) return null;
    return { id: user.id };
  } catch {
    return null;
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return browserPreflightResponse(req);
  const result = await handleShopifyAdmin(req, { config: config(), lookupUser });
  return jsonResponse(req, result.body, result.status);
});
