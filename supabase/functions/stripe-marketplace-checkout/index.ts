/**
 * Buy-and-post Checkout Session. TEST MODE ONLY.
 * Rejects any secret that does not start with sk_test_.
 * Application fee is included only when a test connected account id is set.
 * Connect onboarding is not live.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { browserPreflightResponse, jsonResponse } from "../_shared/cors.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return browserPreflightResponse(req);
  const key = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
  if (!key.startsWith("sk_test_")) {
    return jsonResponse(req, {
      charged: false,
      note: key
        ? "Refused: marketplace checkout accepts sk_test_ only. No live charge was made."
        : "STRIPE_SECRET_KEY is not set. No charge was made.",
    }, key ? 400 : 200);
  }

  let price = 0;
  let postage = 0;
  let rate = 0.06;
  try {
    const body = await req.json() as { price_gbp?: number; postage_gbp?: number; commission_rate?: number; success_url?: string; cancel_url?: string };
    price = Number(body.price_gbp);
    postage = Number(body.postage_gbp);
    const requested = Number(body.commission_rate);
    if (Number.isFinite(requested)) rate = Math.min(0.08, Math.max(0.05, requested));
    if (!Number.isFinite(price) || price <= 0) {
      return jsonResponse(req, { error: "price_gbp is required" }, 400);
    }
    const amount = Math.round((price + (Number.isFinite(postage) ? postage : 0)) * 100);
    const fee = Math.round(price * rate * 100);
    const connect = Deno.env.get("STRIPE_CONNECT_ENABLED") === "true";
    const account = Deno.env.get("STRIPE_TEST_CONNECTED_ACCOUNT") ?? "";
    const params = new URLSearchParams();
    params.set("mode", "payment");
    params.set("success_url", body.success_url || "https://example.com/success");
    params.set("cancel_url", body.cancel_url || "https://example.com/cancel");
    params.set("line_items[0][quantity]", "1");
    params.set("line_items[0][price_data][currency]", "gbp");
    params.set("line_items[0][price_data][unit_amount]", String(amount));
    params.set("line_items[0][price_data][product_data][name]", "Marginn posted item (test)");
    params.set("metadata[commission_rate]", String(rate));
    params.set("metadata[application_fee_pence]", String(fee));
    params.set("metadata[fee_collected]", connect && account ? "test" : "not_live");
    if (connect && account.startsWith("acct_")) {
      params.set("payment_intent_data[application_fee_amount]", String(fee));
      params.set("payment_intent_data[transfer_data][destination]", account);
    }
    const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: params,
    });
    const session = await response.json() as { url?: string; error?: { message?: string } };
    if (!response.ok) {
      return jsonResponse(req, { charged: false, note: session.error?.message ?? "Test checkout was not created." }, 200);
    }
    return jsonResponse(req, {
      charged: false,
      mode: "test",
      url: session.url ?? null,
      application_fee_pence: fee,
      fee_collected: connect && account ? "test_destination" : "not_live",
      note: "Stripe test Checkout only. The application fee is not collected unless a test connected account is configured. Connect onboarding is not live.",
    }, 200);
  } catch {
    return jsonResponse(req, { error: "Invalid JSON" }, 400);
  }
});
