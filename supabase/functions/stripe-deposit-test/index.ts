/**
 * Deposit PaymentIntent in Stripe TEST MODE only.
 * Refuses any secret that does not start with sk_test_.
 * No live charges are possible from this function.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { browserPreflightResponse, corsHeadersForRequest, jsonResponse } from "../_shared/cors.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return browserPreflightResponse(req);
  const key = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
  if (!key) {
    return jsonResponse(req, {
      mode: "unconfigured",
      charged: false,
      note: "STRIPE_SECRET_KEY is not set. No deposit was taken.",
    }, 200);
  }
  if (!key.startsWith("sk_test_")) {
    return jsonResponse(req, {
      mode: "refused",
      charged: false,
      note: "This function only accepts a Stripe test secret (sk_test_). A live key was refused. No charge was made.",
    }, 400);
  }

  let amount = 200;
  try {
    const body = await req.json() as { amount_pence?: number };
    const raw = Number(body.amount_pence);
    if (Number.isFinite(raw) && raw >= 30 && raw <= 5000) amount = Math.round(raw);
  } catch {
    return jsonResponse(req, { error: "Invalid JSON" }, 400);
  }

  const params = new URLSearchParams();
  params.set("amount", String(amount));
  params.set("currency", "gbp");
  params.set("capture_method", "manual");
  params.set("description", "Marginn reserve deposit (test)");
  params.set("metadata[purpose]", "charity_reserve_deposit");

  const response = await fetch("https://api.stripe.com/v1/payment_intents", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params,
  });
  const payload = await response.json() as { id?: string; client_secret?: string; error?: { message?: string } };
  if (!response.ok) {
    return jsonResponse(req, {
      mode: "test",
      charged: false,
      note: payload.error?.message ?? "Stripe test PaymentIntent was not created.",
    }, 200);
  }
  return jsonResponse(req, {
    mode: "test",
    charged: false,
    payment_intent_id: payload.id ?? null,
    note: "Test-mode authorisation only. Capture is manual and is not performed here. No live charge.",
  }, 200);
});
