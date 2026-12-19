/**
 * Local JWT checks for Test Scanner 1.
 * Asymmetric tokens are verified with the project JWKS. HS256 tokens cannot be
 * verified without the JWT secret, so the caller falls back to getClaims/getUser.
 */

export interface JwtParts {
  header: { alg?: string; kid?: string };
  payload: { sub?: string; exp?: number; role?: string };
  signingInput: string;
  signature: Uint8Array;
}

function b64urlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlJson(input: string): Record<string, unknown> {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(input))) as Record<string, unknown>;
}

export function parseJwt(token: string): JwtParts | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = b64urlJson(parts[0]!) as JwtParts["header"];
    const payload = b64urlJson(parts[1]!) as JwtParts["payload"];
    return {
      header,
      payload,
      signingInput: `${parts[0]}.${parts[1]}`,
      signature: b64urlToBytes(parts[2]!),
    };
  } catch {
    return null;
  }
}

export function bearerToken(req: Request): string {
  const auth = req.headers.get("Authorization") ?? req.headers.get("authorization") ?? "";
  return auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
}

export function unexpiredSub(payload: { sub?: string; exp?: number }): string | null {
  if (typeof payload.exp === "number" && payload.exp * 1000 < Date.now()) return null;
  return typeof payload.sub === "string" && payload.sub ? payload.sub : null;
}

type Jwk = JsonWebKey & { kid?: string; alg?: string };

let jwksCache: { keys: Jwk[]; loadedAt: number } | null = null;

export async function prewarmJwks(supabaseUrl: string): Promise<void> {
  if (!supabaseUrl) return;
  await loadJwks(supabaseUrl);
}

async function loadJwks(supabaseUrl: string): Promise<Jwk[]> {
  if (jwksCache && Date.now() - jwksCache.loadedAt < 10 * 60_000) return jwksCache.keys;
  const res = await fetch(`${supabaseUrl.replace(/\/$/, "")}/auth/v1/.well-known/jwks.json`, {
    signal: AbortSignal.timeout(1500),
  });
  if (!res.ok) return jwksCache?.keys ?? [];
  const json = await res.json() as { keys?: Jwk[] };
  const keys = Array.isArray(json.keys) ? json.keys : [];
  jwksCache = { keys, loadedAt: Date.now() };
  return keys;
}

async function verifyWithJwk(parts: JwtParts, jwk: Jwk): Promise<boolean> {
  const alg = parts.header.alg ?? "";
  const data = new TextEncoder().encode(parts.signingInput);
  if (alg === "RS256") {
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    return crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, parts.signature, data);
  }
  if (alg === "ES256") {
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, parts.signature, data);
  }
  return false;
}

/** Returns the user id when the JWT signature checks out locally. Null means fall back. */
export async function verifyJwtLocally(token: string, supabaseUrl: string): Promise<string | null> {
  const parts = parseJwt(token);
  if (!parts) return null;
  const sub = unexpiredSub(parts.payload);
  if (!sub) return null;
  const alg = parts.header.alg ?? "";
  if (alg !== "RS256" && alg !== "ES256") return null;
  if (!supabaseUrl) return null;
  try {
    const keys = await loadJwks(supabaseUrl);
    const match = keys.find((key) => !parts.header.kid || key.kid === parts.header.kid) ?? keys[0];
    if (!match) return null;
    const ok = await verifyWithJwk(parts, match);
    return ok ? sub : null;
  } catch {
    return null;
  }
}
