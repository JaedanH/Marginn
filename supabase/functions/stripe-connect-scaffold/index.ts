/**
 * Stripe Connect scaffold. Not live.
 * Refuses any secret that does not start with sk_test_.
 * Does not create a connected account or an account link.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { browserPreflightResponse, jsonResponse } from "../_shared/cors.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return browserPreflightResponse(req);
  const key = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
  if (key && !key.startsWith("sk_test_")) {
    return jsonResponse(req, {
      live: false,
      onboarded: false,
      note: "Refused: Connect scaffold accepts sk_test_ only. No account was created.",
    }, 400);
  }
  const enabled = Deno.env.get("STRIPE_CONNECT_ENABLED") === "true";
  return jsonResponse(req, {
    live: false,
    onboarded: false,
    scaffold: enabled,
    note: enabled
      ? "STRIPE_CONNECT_ENABLED is set, but onboarding is still not live. No account link was created."
      : "Stripe Connect onboarding is off. Shops are not paid out. The 6% application fee is a placeholder.",
  }, 200);
});
