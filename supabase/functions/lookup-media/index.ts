/**
 * Public catalogue lookup for ISBN / EAN / UPC.
 * Open Library, Google Books, MusicBrainz, Cover Art Archive. No scraping.
 * Sends a proper User-Agent. MusicBrainz requires one; browsers cannot set it.
 * No shop data and no secrets. verify_jwt is false so the floor works before sign-in.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { browserPreflightResponse, jsonResponse } from "../_shared/cors.ts";
import { MARGINN_CATALOGUE_USER_AGENT, lookupCatalogue, parseBarcode } from "../_shared/mediaCatalogue.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return browserPreflightResponse(req);
  if (req.method !== "POST") return jsonResponse(req, { ok: false, error: "POST a barcode." }, 405);

  let code = "";
  try {
    const body = await req.json() as { code?: string };
    code = String(body.code ?? "");
  } catch {
    return jsonResponse(req, { ok: false, error: "Invalid JSON" }, 400);
  }

  const parsed = parseBarcode(code);
  if (!parsed.ok) return jsonResponse(req, { ok: false, error: parsed.error }, 400);

  const record = await lookupCatalogue(parsed, { userAgent: MARGINN_CATALOGUE_USER_AGENT });
  return jsonResponse(req, { ok: true, record }, 200);
});
