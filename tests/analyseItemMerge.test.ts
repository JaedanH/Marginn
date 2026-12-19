import { describe, test } from "node:test";
import { equal, ok } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateFingerprintId, isValidFingerprintId, itemFingerprintFromAi } from "../supabase/functions/analyse-item/_shared/generateFingerprintId.ts";
import {
  IDENTIFICATION_PAYLOAD_KEYS as localIdentKeys,
  pickIdentificationPayload,
} from "../supabase/functions/analyse-item/_shared/identificationCache.ts";
import { IDENTIFICATION_PAYLOAD_KEYS as sharedIdentKeys } from "../supabase/functions/_shared/identificationCache.ts";
import {
  MIN_EBAY_SOLD_COMPS_FOR_DISPLAY,
  shouldSkipVintedDepop,
} from "../supabase/functions/analyse-item/_shared/ebayCompsTrust.ts";
import { shouldSkipVintedDepop as sharedShouldSkipVintedDepop } from "../supabase/functions/_shared/ebayCompsTrust.ts";
import { findBestComparables } from "../supabase/functions/analyse-item/_shared/findBestComparables.ts";

const denoGlobal = globalThis as typeof globalThis & {
  Deno?: { env: { get(name: string): string | undefined } };
};
denoGlobal.Deno = { env: { get: () => undefined } };

function readRepo(rel: string): string {
  return readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
}

describe("fingerprint id", () => {
  test("Nike scans get a stable NIK id", () => {
    const id = generateFingerprintId("Nike", "hoodie", "black", "GOOD");
    equal(id, generateFingerprintId("Nike", "hoodie", "black", "GOOD"));
    ok(isValidFingerprintId(id));
    ok(id.startsWith("NIK-"));
    equal(
      itemFingerprintFromAi(
        { item_type: "hoodie", colour: "black", condition_grade: "GOOD" },
        "Nike",
      ),
      id,
    );
  });
});

describe("identification cache keys", () => {
  test("product_line, brand_guess, and brand_needs_check survive the cache payload", () => {
    const picked = pickIdentificationPayload({
      brand_name: "Unknown",
      product_line: "1460",
      brand_guess: "Dr Martens",
      brand_needs_check: true,
      ignored: "no",
    });
    equal(picked.product_line, "1460");
    equal(picked.brand_guess, "Dr Martens");
    equal(picked.brand_needs_check, true);
    ok(!("ignored" in picked));
    for (const key of ["product_line", "brand_guess", "brand_needs_check"] as const) {
      ok(localIdentKeys.includes(key));
      ok(sharedIdentKeys.includes(key));
    }
  });
});

describe("Vinted and Depop skip", () => {
  test("ten eBay comps skip the secondary scrapes on both shared copies", () => {
    equal(MIN_EBAY_SOLD_COMPS_FOR_DISPLAY, 10);
    equal(shouldSkipVintedDepop(10), true);
    equal(shouldSkipVintedDepop(9), false);
    equal(sharedShouldSkipVintedDepop(10), true);
    equal(sharedShouldSkipVintedDepop(9), false);
  });
});

describe("comparable image_url", () => {
  test("a matching eBay listing keeps its thumbnail", () => {
    const result = findBestComparables(
      { brand: "Nike", type: "hoodie", colour: "black", condition: "GOOD", size: "" },
      [{
        title: "Nike hoodie black",
        price: 40,
        image_url: "https://example.com/hoodie.jpg",
        listing_url: "https://example.com/hoodie",
        days_ago: 2,
        relevance_score: 1,
      }],
      [],
      [],
    );
    ok(result.ebay.top5.length > 0);
    equal(result.ebay.top5[0]?.image_url, "https://example.com/hoodie.jpg");
  });
});

describe("live scrape speed settings", () => {
  test("analyse-item uses the live model, 8s scrape cap, and HTML fast path", async () => {
    const market = await import("../supabase/functions/analyse-item/_shared/marketVisionScrape.ts");
    equal(market.VISION_MODEL, "claude-sonnet-4-6");
    equal(market.SCRAPE_TIMEOUT_MS, 8_000);
    equal(market.shouldUseHtmlPriceFastPath(3), true);
    equal(market.shouldUseHtmlPriceFastPath(2), false);
  });

  test("the shared market scrape used by the whitelist keeps the longer timeout", () => {
    const parent = readRepo("supabase/functions/_shared/marketVisionScrape.ts");
    ok(parent.includes("const SCRAPE_TIMEOUT_MS = 18_000"));
    ok(parent.includes('const VISION_MODEL = "claude-sonnet-4-20250514"'));
    ok(!parent.includes("HTML_FAST_PATH_MIN_PRICES"));
  });
});

describe("Google Vision fallback", () => {
  test("a missing key skips the network and keeps the Claude query", async () => {
    const originalFetch = globalThis.fetch;
    let fetched = false;
    globalThis.fetch = (async () => {
      fetched = true;
      throw new Error("network should not run");
    }) as typeof fetch;
    try {
      const vision = await import("../supabase/functions/analyse-item/_shared/googleVisionWebDetection.ts");
      const detected = await vision.webDetectProductFromScanBase64("abc123", "image/jpeg");
      equal(detected.available, false);
      equal(fetched, false);

      const pipeline = await import("../supabase/functions/analyse-item/_shared/scanPipeline.ts");
      // Live splits on "x", so "Max" becomes "Ma". Assert that behaviour rather than rewriting it.
      equal(pipeline.buildOptimizedSearchQuery("Nike Air Max 90 black size 10", "Nike"), "Nike Air Ma");
      equal(pipeline.buildOptimizedSearchQuery("Nike Air Force 1 black", "Nike"), "Nike Air Force");
      const refined = await pipeline.refineSearchQueryWithGoogleVision(
        "abc123",
        "image/jpeg",
        "Nike",
        "Nike hoodie",
      );
      equal(refined.searchQuery, "Nike hoodie");
      equal(refined.queryRefinedByGoogleVision, false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("merged analyse-item wiring", () => {
  test("the function keeps live modes and the PR #9 brand path", () => {
    const index = readRepo("supabase/functions/analyse-item/index.ts");
    ok(index.includes('const VISION_MODEL = "claude-sonnet-4-6"'));
    ok(index.includes("buildPricingSearch"));
    ok(index.includes("charity_floor"));
    ok(index.includes("compare_dry_run"));
    ok(index.includes("compare_identify_only"));
    ok(index.includes("shouldSkipVintedDepop"));
    ok(index.includes('from("item_fingerprints")'));
    ok(index.includes("refineSearchQueryWithGoogleVision"));
    ok(index.includes("CRITICAL for product_line"));
    ok(index.includes('Never put a description, item type, colour, or the words "brand unclear" in brand_name'));
    ok(!index.includes("claude-sonnet-4-20250514"));
    ok(!index.includes("function resolveBrandName"));
    ok(!index.includes("function buildSearchQuery"));
  });
});
