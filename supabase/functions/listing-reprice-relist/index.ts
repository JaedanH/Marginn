/**
 * Manual and scheduled reprice/relist check.
 * The hourly database schedule is public.run_due_listing_reprices() in
 * 20261217180000_listing_parity.sql. This function runs the same rules on
 * the listings the caller sends, so the shop screen can check without
 * waiting for cron. It does not scrape and it does not call a marketplace
 * that is not in the payload.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { browserPreflightResponse, jsonResponse } from "../_shared/cors.ts";
import { runDueReprices } from "../../../src/listings/reprice.ts";
import type { SellingStrategy, WorkflowListing } from "../../../src/listings/workflow.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return browserPreflightResponse(req);
  if (req.method !== "POST") {
    return jsonResponse(req, { note: "POST the active listings and their strategies." }, 405);
  }
  let body: { listings?: WorkflowListing[]; strategies?: SellingStrategy[]; now?: string };
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { error: "Invalid JSON" }, 400);
  }
  if (!Array.isArray(body.listings) || !Array.isArray(body.strategies)) {
    return jsonResponse(req, { error: "listings and strategies are required." }, 400);
  }
  const now = body.now && !Number.isNaN(Date.parse(body.now)) ? body.now : new Date().toISOString();
  const run = runDueReprices(body.listings, body.strategies, now);
  return jsonResponse(req, {
    ...run,
    note: "Price drops stop at the floor. Relist is recorded for official channels only when the shop runs the connected export. Nothing was scraped.",
  }, 200);
});
