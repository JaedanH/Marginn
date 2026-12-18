/**
 * Shopify webhook HMAC. Header `X-Shopify-Hmac-Sha256` is base64(HMAC-SHA256(rawBody, secret)).
 * https://shopify.dev/docs/apps/build/webhooks/subscribe/https
 */

/** Byte-wise compare that does not return on the first mismatch. */
export function timingSafeEqualString(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  const length = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < length; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary);
}

export async function shopifyWebhookDigest(rawBody: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  return bytesToBase64(new Uint8Array(signature));
}

/**
 * True only when `secret` is set and `header` matches HMAC-SHA256 of the raw body.
 * Empty secret and a missing header both fail. The digest compare does not short-circuit.
 */
export async function verifyShopifyWebhookSignature(
  rawBody: string,
  header: string | null | undefined,
  secret: string | null | undefined,
): Promise<boolean> {
  const key = secret ?? "";
  const presented = header ?? "";
  if (!key.trim() || !presented) return false;
  const digest = await shopifyWebhookDigest(rawBody, key);
  return timingSafeEqualString(digest, presented);
}
