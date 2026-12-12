/**
 * eBay OAuth redirect (RuName auth accepted URL).
 * Sandbox by default. The refresh token is stored with the service role
 * and is never returned to the browser.
 *
 * Redirect URL to register on the RuName:
 *   https://<project-ref>.supabase.co/functions/v1/ebay-oauth-callback
 *
 * Scopes: sell.inventory, sell.account, sell.fulfillment.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { browserPreflightResponse, jsonResponse } from "../_shared/cors.ts";

const SCOPES = [
  "https://api.ebay.com/oauth/api_scope/sell.inventory",
  "https://api.ebay.com/oauth/api_scope/sell.account",
  "https://api.ebay.com/oauth/api_scope/sell.fulfillment",
].join(" ");

serve(async (req) => {
  if (req.method === "OPTIONS") return browserPreflightResponse(req);
  const production = (Deno.env.get("EBAY_ENV") ?? "sandbox").toLowerCase() === "production";
  if (production && Deno.env.get("EBAY_ALLOW_PRODUCTION") !== "true") {
    return jsonResponse(req, {
      connected: false,
      mode: "sandbox",
      note: "Refused: EBAY_ENV=production without EBAY_ALLOW_PRODUCTION. Staying on sandbox. No token was stored.",
    }, 400);
  }
  const isSandbox = !production;
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const shopId = url.searchParams.get("state");
  if (!code) {
    return jsonResponse(req, {
      connected: false,
      mode: isSandbox ? "sandbox" : "production",
      note: "Waiting for the eBay consent redirect. Register this function URL as the RuName auth accepted URL.",
    }, 200);
  }

  const clientId = Deno.env.get("EBAY_CLIENT_ID") ?? Deno.env.get("EBAY_APP_ID") ?? "";
  const clientSecret = Deno.env.get("EBAY_CLIENT_SECRET") ?? Deno.env.get("EBAY_CERT_ID") ?? "";
  const ruName = Deno.env.get("EBAY_RUNAME") ?? "";
  if (!clientId || !clientSecret || !ruName) {
    return jsonResponse(req, {
      connected: false,
      mode: "sandbox",
      note: "EBAY_CLIENT_ID, EBAY_CLIENT_SECRET, or EBAY_RUNAME is missing. The code was not exchanged and is not shown here.",
    }, 200);
  }

  const tokenHost = isSandbox ? "https://api.sandbox.ebay.com" : "https://api.ebay.com";
  const tokenRes = await fetch(`${tokenHost}/identity/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: ruName,
      scope: SCOPES,
    }),
  });
  if (!tokenRes.ok) {
    return jsonResponse(req, {
      connected: false,
      mode: isSandbox ? "sandbox" : "production",
      note: `eBay token exchange failed (${tokenRes.status}). No token was stored or returned.`,
    }, 200);
  }
  const token = await tokenRes.json() as { refresh_token?: string };
  if (!token.refresh_token) {
    return jsonResponse(req, { connected: false, note: "eBay did not return a refresh token. Nothing was stored." }, 200);
  }

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const shop = shopId && /^[0-9a-f-]{36}$/i.test(shopId) ? shopId : "";
  if (!serviceKey || !supabaseUrl || !shop || !isSandbox) {
    return jsonResponse(req, {
      connected: false,
      mode: isSandbox ? "sandbox" : "production",
      note: isSandbox
        ? "Token exchange succeeded but it was not stored. Pass the shop id as the OAuth state and set SUPABASE_SERVICE_ROLE_KEY. The token was not returned."
        : "Production tokens are not stored. The table accepts sandbox only.",
    }, 200);
  }

  const saved = await fetch(`${supabaseUrl}/rest/v1/charity_ebay_accounts?on_conflict=shop_id`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates",
    },
    body: JSON.stringify({
      shop_id: shop,
      environment: "sandbox",
      refresh_token: token.refresh_token,
      connected_at: new Date().toISOString(),
    }),
  });
  const note = saved.ok
    ? "Sandbox account stored for this shop. Volunteers cannot read the token."
    : `Token was not stored (${saved.status}). It was not returned to the browser.`;
  return htmlPage(saved.ok, note);
});

function htmlPage(ok: boolean, note: string): Response {
  const safe = note.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[char] ?? char));
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>eBay sandbox</title></head><body style="font-family:sans-serif;padding:2rem;max-width:40rem"><p style="letter-spacing:.12em;text-transform:uppercase;font-size:.75rem">eBay sandbox</p><h1>${ok ? "Sandbox connected" : "Not connected"}</h1><p>${safe}</p><p>Production tokens are not stored. This page does not show the token.</p></body></html>`;
  return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
}
