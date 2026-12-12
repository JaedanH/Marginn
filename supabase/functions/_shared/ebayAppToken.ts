/**
 * eBay client-credentials token for Browse API calls.
 * Sandbox unless EBAY_ENV=production and EBAY_ALLOW_PRODUCTION=true.
 * Callers pass env in; this module does not read Deno.env itself.
 */

export interface EbayEnv {
  get(name: string): string | undefined;
}

export interface EbayRuntime {
  host: string;
  mode: "sandbox" | "production";
}

export function ebayRuntimeFromEnv(env: EbayEnv): EbayRuntime {
  const name = (env.get("EBAY_ENV") ?? "sandbox").toLowerCase();
  const production = name === "production" && env.get("EBAY_ALLOW_PRODUCTION") === "true";
  return {
    host: production ? "https://api.ebay.com" : "https://api.sandbox.ebay.com",
    mode: production ? "production" : "sandbox",
  };
}

export function ebayClientCredentials(env: EbayEnv): { clientId: string; clientSecret: string } {
  return {
    clientId: env.get("EBAY_CLIENT_ID") ?? env.get("EBAY_APP_ID") ?? "",
    clientSecret: env.get("EBAY_CLIENT_SECRET") ?? env.get("EBAY_CERT_ID") ?? "",
  };
}

export async function fetchEbayClientToken(args: {
  host: string;
  clientId: string;
  clientSecret: string;
  fetchImpl?: typeof fetch;
}): Promise<string | null> {
  if (!args.clientId || !args.clientSecret) return null;
  const fetchImpl = args.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(`${args.host}/identity/v1/oauth2/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${args.clientId}:${args.clientSecret}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials&scope=https://api.ebay.com/oauth/api_scope",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const token = await response.json() as { access_token?: string };
    return typeof token.access_token === "string" && token.access_token ? token.access_token : null;
  } catch {
    return null;
  }
}
