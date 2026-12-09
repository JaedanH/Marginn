/**
 * Poll eBay Fulfillment orders for the sandbox user in EBAY_REFRESH_TOKEN.
 * Returns order ids and payment status only. Not scheduled. No scraping.
 * Per-shop tokens in charity_ebay_accounts are read by a later job with the service role.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { browserPreflightResponse, jsonResponse } from "../_shared/cors.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return browserPreflightResponse(req);
  const production = (Deno.env.get("EBAY_ENV") ?? "sandbox").toLowerCase() === "production"
    && Deno.env.get("EBAY_ALLOW_PRODUCTION") === "true";
  const host = production ? "https://api.ebay.com" : "https://api.sandbox.ebay.com";
  const clientId = Deno.env.get("EBAY_CLIENT_ID") ?? "";
  const clientSecret = Deno.env.get("EBAY_CLIENT_SECRET") ?? "";
  const refresh = Deno.env.get("EBAY_REFRESH_TOKEN") ?? "";
  if (!clientId || !clientSecret || !refresh) {
    return jsonResponse(req, {
      mode: production ? "production" : "sandbox",
      orders: [],
      note: "Fulfillment polling is not connected. Set a sandbox EBAY_REFRESH_TOKEN. No orders were invented.",
    }, 200);
  }
  const tokenRes = await fetch(`${host}/identity/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refresh)}&scope=${encodeURIComponent("https://api.ebay.com/oauth/api_scope/sell.fulfillment")}`,
  });
  if (!tokenRes.ok) {
    return jsonResponse(req, { mode: "sandbox", orders: [], note: `Token refresh failed (${tokenRes.status}).` }, 200);
  }
  const token = await tokenRes.json() as { access_token?: string };
  if (!token.access_token) {
    return jsonResponse(req, { mode: "sandbox", orders: [], note: "No access token." }, 200);
  }
  const ordersRes = await fetch(`${host}/sell/fulfillment/v1/order?limit=20`, {
    headers: { Authorization: `Bearer ${token.access_token}` },
  });
  if (!ordersRes.ok) {
    return jsonResponse(req, { mode: "sandbox", orders: [], note: `Fulfillment API returned ${ordersRes.status}.` }, 200);
  }
  const body = await ordersRes.json() as { orders?: Array<{ orderId?: string; orderPaymentStatus?: string }> };
  const orders = (body.orders ?? []).map((order) => ({
    orderId: order.orderId ?? "",
    paymentStatus: order.orderPaymentStatus ?? "",
  }));
  return jsonResponse(req, {
    mode: production ? "production" : "sandbox",
    orders,
    note: "Sandbox order ids only. When one of these matches a Marginn listing, withdraw that listing. This poll is not on a schedule.",
  }, 200);
});
