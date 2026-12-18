import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { timingSafeEqualString, verifyShopifyWebhookSignature } from "../supabase/functions/_shared/shopifyHmac.ts";
import { handleShopifyAdmin, type ShopifyAdminConfig } from "../supabase/functions/_shared/shopifyAdmin.ts";
import { handleShopifyWebhook } from "../supabase/functions/_shared/shopifyWebhook.ts";

const SECRET = "shopify-webhook-test-secret";

function sign(raw: string, secret = SECRET): string {
  return createHmac("sha256", secret).update(raw, "utf8").digest("base64");
}

function webhookRequest(raw: string, header?: string, topic = "orders/paid"): Request {
  const headers = new Headers({ "Content-Type": "application/json", "X-Shopify-Topic": topic });
  if (header !== undefined) headers.set("X-Shopify-Hmac-Sha256", header);
  return new Request("https://example.test/functions/v1/shopify-webhook", {
    method: "POST",
    headers,
    body: raw,
  });
}

const ORDER_BODY = JSON.stringify({
  id: 9001,
  line_items: [{ sku: "SH-B1-003" }, { sku: "" }, {}],
});

const connectedShop: ShopifyAdminConfig = {
  domain: "charity-shop.myshopify.com",
  token: "shpat_test",
  version: "2024-10",
  configured: true,
};

describe("Shopify webhook HMAC", () => {
  it("accepts a valid base64 HMAC-SHA256 of the raw body", async () => {
    const header = sign(ORDER_BODY);
    assert.equal(await verifyShopifyWebhookSignature(ORDER_BODY, header, SECRET), true);
    const result = await handleShopifyWebhook(webhookRequest(ORDER_BODY, header), {
      secret: SECRET,
      shopConfigured: true,
    });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.orders, [{ orderId: "9001", sku: "SH-B1-003" }]);
    assert.equal(result.body.note, "Shopify order webhook accepted.");
  });

  it("accepts a signed products/update payload", async () => {
    const raw = JSON.stringify({ id: 42, title: "Levi's 501", variants: [{ sku: "SH-B1-003" }] });
    const result = await handleShopifyWebhook(webhookRequest(raw, sign(raw), "products/update"), {
      secret: SECRET,
      shopConfigured: true,
    });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.orders, []);
  });

  it("rejects an invalid signature", async () => {
    const header = sign(ORDER_BODY, "other-secret");
    assert.equal(await verifyShopifyWebhookSignature(ORDER_BODY, header, SECRET), false);
    const result = await handleShopifyWebhook(webhookRequest(ORDER_BODY, header), {
      secret: SECRET,
      shopConfigured: true,
    });
    assert.equal(result.status, 401);
    assert.equal(result.body.note, "Shopify webhook signature was not accepted.");
    assert.equal(result.body.configured, true);
  });

  it("rejects a signature over a different body", async () => {
    const header = sign(ORDER_BODY);
    const tampered = ORDER_BODY.replace("9001", "9002");
    const result = await handleShopifyWebhook(webhookRequest(tampered, header), {
      secret: SECRET,
      shopConfigured: false,
    });
    assert.equal(result.status, 401);
    assert.equal(result.body.configured, false);
  });

  it("rejects a missing signature", async () => {
    assert.equal(await verifyShopifyWebhookSignature(ORDER_BODY, null, SECRET), false);
    assert.equal(await verifyShopifyWebhookSignature(ORDER_BODY, "", SECRET), false);
    const result = await handleShopifyWebhook(webhookRequest(ORDER_BODY), {
      secret: SECRET,
      shopConfigured: true,
    });
    assert.equal(result.status, 401);
    assert.equal(result.body.note, "Shopify webhook signature was not accepted.");
  });

  it("rejects every signature when the secret is unset", async () => {
    const header = sign(ORDER_BODY, "");
    assert.equal(await verifyShopifyWebhookSignature(ORDER_BODY, header, ""), false);
    assert.equal(await verifyShopifyWebhookSignature(ORDER_BODY, header, undefined), false);
    assert.equal(await verifyShopifyWebhookSignature(ORDER_BODY, header, "   "), false);
    for (const secret of [undefined, "", "   "]) {
      const result = await handleShopifyWebhook(webhookRequest(ORDER_BODY, header), {
        secret,
        shopConfigured: true,
      });
      assert.equal(result.status, 401);
    }
  });

  it("rejects a non-JSON body after a valid signature", async () => {
    const raw = "not-json";
    const result = await handleShopifyWebhook(webhookRequest(raw, sign(raw)), {
      secret: SECRET,
      shopConfigured: true,
    });
    assert.equal(result.status, 400);
    assert.equal(result.body.note, "Shopify webhook body was not JSON.");
  });

  it("compares signatures without a short-circuit equality", () => {
    assert.equal(timingSafeEqualString("abc", "abc"), true);
    assert.equal(timingSafeEqualString("abc", "abd"), false);
    assert.equal(timingSafeEqualString("abc", "ab"), false);
    assert.equal(timingSafeEqualString("", ""), true);
    const source = readFileSync(new URL("../supabase/functions/_shared/shopifyHmac.ts", import.meta.url), "utf8");
    assert.match(source, /timingSafeEqualString\(digest, presented\)/);
    assert.doesNotMatch(source, /digest\s*===|===\s*presented|===\s*header/);
  });

  it("turns gateway JWT off for the webhook function and leaves it on for admin", () => {
    const config = readFileSync(new URL("../supabase/config.toml", import.meta.url), "utf8");
    assert.match(config, /\[functions\.shopify-webhook\]\s+verify_jwt = false/);
    assert.match(config, /\[functions\.shopify-admin\]\s+verify_jwt = true/);
    const admin = readFileSync(new URL("../supabase/functions/shopify-admin/index.ts", import.meta.url), "utf8");
    assert.match(admin, /getUser\(jwt\)/);
    const webhook = readFileSync(new URL("../supabase/functions/shopify-webhook/index.ts", import.meta.url), "utf8");
    assert.match(webhook, /SHOPIFY_WEBHOOK_SECRET/);
  });
});

describe("Shopify admin JWT", () => {
  it("rejects the admin path when no user JWT is sent", async () => {
    let lookups = 0;
    let fetches = 0;
    const result = await handleShopifyAdmin(new Request("https://example.test/functions/v1/shopify-admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "archive", externalId: "99" }),
    }), {
      config: connectedShop,
      lookupUser: async () => {
        lookups += 1;
        return { id: "user-1" };
      },
      fetchImpl: async () => {
        fetches += 1;
        return new Response("{}", { status: 200 });
      },
    });
    assert.equal(result.status, 401);
    assert.deepEqual(result.body, { error: "Unauthorized" });
    assert.equal(lookups, 0);
    assert.equal(fetches, 0);
  });

  it("rejects a bearer token Auth does not accept", async () => {
    let fetches = 0;
    const result = await handleShopifyAdmin(new Request("https://example.test/functions/v1/shopify-admin", {
      method: "POST",
      headers: { Authorization: "Bearer not-a-user-jwt", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "orders" }),
    }), {
      config: connectedShop,
      lookupUser: async () => null,
      fetchImpl: async () => {
        fetches += 1;
        return new Response("{}", { status: 200 });
      },
    });
    assert.equal(result.status, 401);
    assert.deepEqual(result.body, { error: "Invalid session" });
    assert.equal(fetches, 0);
  });

  it("archives a product when the user JWT is valid", async () => {
    const seen: Array<{ url: string; method: string; token: string }> = [];
    const result = await handleShopifyAdmin(new Request("https://example.test/functions/v1/shopify-admin", {
      method: "POST",
      headers: { Authorization: "Bearer user-jwt", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "archive", externalId: "99" }),
    }), {
      config: connectedShop,
      lookupUser: async (jwt) => (jwt === "user-jwt" ? { id: "user-1" } : null),
      fetchImpl: async (input, init) => {
        const headers = new Headers(init?.headers);
        seen.push({
          url: String(input),
          method: init?.method ?? "GET",
          token: headers.get("X-Shopify-Access-Token") ?? "",
        });
        return new Response("{}", { status: 200 });
      },
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.ended, true);
    assert.equal(result.body.note, "Shopify product archived.");
    assert.deepEqual(seen, [{
      url: "https://charity-shop.myshopify.com/admin/api/2024-10/products/99.json",
      method: "PUT",
      token: "shpat_test",
    }]);
  });
});
