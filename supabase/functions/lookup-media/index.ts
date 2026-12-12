/**
 * Public catalogue lookup for ISBN / EAN / UPC.
 * Open Library, Google Books, MusicBrainz, Cover Art Archive,
 * then eBay Browse GTIN search for games, DVDs, and other barcodes.
 * No scraping. Sends a proper User-Agent. MusicBrainz requires one; browsers cannot set it.
 * eBay uses the same EBAY_CLIENT_ID / EBAY_CLIENT_SECRET as ebay-browse.
 * No shop data. verify_jwt is false so the floor works before sign-in.
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { browserPreflightResponse, jsonResponse } from "../_shared/cors.ts";
import { ebayClientCredentials, ebayRuntimeFromEnv, fetchEbayClientToken } from "../_shared/ebayAppToken.ts";
import { searchEbayByGtin } from "../_shared/ebayGtinLookup.ts";
import { MARGINN_CATALOGUE_USER_AGENT, lookupCatalogue, parseBarcode } from "../_shared/mediaCatalogue.ts";

function denoEnv(): { get(name: string): string | undefined } {
  return { get: (name) => Deno.env.get(name) };
}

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

  const env = denoEnv();
  const creds = ebayClientCredentials(env);
  const ebayConfigured = Boolean(creds.clientId && creds.clientSecret);
  const record = await lookupCatalogue(parsed, {
    userAgent: MARGINN_CATALOGUE_USER_AGENT,
    ebayGtin: ebayConfigured
      ? async (gtin) => {
        const runtime = ebayRuntimeFromEnv(env);
        const token = await fetchEbayClientToken({
          host: runtime.host,
          clientId: creds.clientId,
          clientSecret: creds.clientSecret,
        });
        if (!token) return null;
        return searchEbayByGtin({
          host: runtime.host,
          accessToken: token,
          gtin,
          marketplaceId: "EBAY_GB",
        });
      }
      : undefined,
  });
  return jsonResponse(req, { ok: true, record }, 200);
});
