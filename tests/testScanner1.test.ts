import { describe, test } from "node:test";
import { equal, ok } from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { brandFromOcrText, mergeBrandEvidence } from "../supabase/functions/test-scanner-1/brandNormalise.ts";
import { averageHashFromGray8x8, hammingDistanceHex, normalisePhash } from "../supabase/functions/test-scanner-1/phash.ts";
import { resolveFastResale, whitelistPriceBand } from "../supabase/functions/test-scanner-1/pricingMath.ts";
import { buildFastSearchQuery, isWeakSearchQuery, needsSecondPass } from "../supabase/functions/test-scanner-1/query.ts";
import { scanQuotaBlock } from "../supabase/functions/test-scanner-1/quota.ts";
import { averageHashFromRgba } from "../src/lib/perceptualHash.ts";

describe("fast scanner query", () => {
  test("rejects the single-word queries Vision used to emit", () => {
    equal(isWeakSearchQuery("Pocket"), true);
    equal(isWeakSearchQuery("Coat"), true);
    equal(isWeakSearchQuery("porcelain"), true);
    equal(isWeakSearchQuery("Le Creuset casserole dish"), false);
  });

  test("keeps Le Creuset and the dish in the query", () => {
    const query = buildFastSearchQuery({
      brand: "Le Creuset",
      brandTrusted: true,
      productLine: "",
      itemType: "casserole dish",
      colour: "orange",
      material: "",
      modelQuery: "porcelain",
    });
    ok(query.toLowerCase().includes("le creuset"));
    ok(query.toLowerCase().includes("casserole"));
    equal(isWeakSearchQuery(query), false);
  });

  test("keeps Next on a garment query", () => {
    const query = buildFastSearchQuery({
      brand: "Next",
      brandTrusted: true,
      productLine: "",
      itemType: "coat",
      colour: "navy",
      material: "wool",
      modelQuery: "Coat",
    });
    ok(query.toLowerCase().includes("next"));
    ok(query.toLowerCase().includes("coat"));
  });

  test("asks for a second pass when the brand is only a guess", () => {
    equal(needsSecondPass({
      brand: "Le Creuset",
      brandConfidence: 0.55,
      searchQuery: "Le Creuset casserole dish",
      ocrBrand: "",
    }), true);
    equal(needsSecondPass({
      brand: "Barbour",
      brandConfidence: 0.91,
      searchQuery: "Barbour wax jacket",
      ocrBrand: "Barbour",
    }), false);
  });
});

describe("fast scanner brand cues", () => {
  test("reads Le Creuset and Next from label text", () => {
    equal(brandFromOcrText("LE CREUSET FRANCE 22").brand, "Le Creuset");
    equal(brandFromOcrText("NEXT UK size 12").brand, "Next");
  });

  test("OCR recovers a brand the model only guessed", () => {
    const merged = mergeBrandEvidence({
      modelBrand: "Unknown",
      modelConfidence: 0.3,
      ocrBrand: "Le Creuset",
      ocrConfidence: 0.92,
      logoBrand: "",
      logoConfidence: 0,
    });
    equal(merged.brand, "Le Creuset");
    equal(merged.source, "ocr");
    ok(merged.confidence >= 0.8);
  });
});

describe("fast scanner cache and quota", () => {
  test("accepts a 64-bit perceptual hash and measures distance", () => {
    const samples = Array.from({ length: 64 }, (_, i) => (i < 32 ? 10 : 200));
    const hash = averageHashFromGray8x8(samples);
    equal(normalisePhash(hash), hash);
    equal(hammingDistanceHex(hash, hash), 0);
  });

  test("browser hash matches the same average-hash shape", () => {
    const data = new Uint8ClampedArray(32 * 32 * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 20;
      data[i + 1] = 20;
      data[i + 2] = 20;
      data[i + 3] = 255;
    }
    equal(normalisePhash(averageHashFromRgba(data, 32, 32))?.length, 16);
  });

  test("blocks a free account with no scans left", () => {
    equal(scanQuotaBlock({ plan: "free", scans_limit: 0 }), "Scan limit reached");
    equal(scanQuotaBlock({ plan: "pro", scans_limit: 0 }), null);
    equal(scanQuotaBlock({ plan: "drop_in", token_balance: 0 }), "Insufficient token balance");
  });
});

describe("fast scanner price bands", () => {
  test("uses whitelist median when Browse is thin", () => {
    const band = whitelistPriceBand([
      { item_type: "casserole", listing_title: "Le Creuset casserole", price: 40 },
      { item_type: "casserole", listing_title: "Le Creuset dish", price: 50 },
      { item_type: "casserole", listing_title: "Le Creuset 22cm", price: 45 },
      { item_type: "casserole", listing_title: "Le Creuset oval", price: 55 },
      { item_type: "casserole", listing_title: "Le Creuset round", price: 48 },
    ], "casserole dish");
    ok(band.count >= 5);
    const priced = resolveFastResale({
      browsePrices: [42],
      browseTotal: 1,
      whitelistMedian: band.median,
      whitelistCount: band.count,
      brandBaseline: 40,
      conditionGrade: "GOOD",
    });
    equal(priced.source, "item_whitelist");
    ok(priced.resaleGbp > 0);
  });
});

describe("Test Scanner 1 deploy bundle", () => {
  test("entrypoint resolves every relative import inside the function folder", () => {
    const root = path.join("supabase", "functions", "test-scanner-1");
    const entry = readFileSync(path.join(root, "index.ts"), "utf8");
    ok(entry.includes('claude-haiku-5-5'));
    ok(entry.includes("TEST_SCANNER_MODEL"));
    ok(entry.includes("TEST_SCANNER_SECOND_PASS_MODEL"));
    ok(entry.includes('scanner: SCANNER_ID') || entry.includes('"test-scanner-1"'));
    ok(!entry.includes("../_shared/"));
    const imports = [...entry.matchAll(/from "(\.\/[^"]+)"/g)].map((match) => match[1]!);
    ok(imports.length > 0);
    for (const rel of imports) {
      ok(existsSync(path.join(root, rel)), rel);
    }
    for (const shared of [
      "cors.ts",
      "sanitizeBody.ts",
      "imageValidation.ts",
      "rateLimit.ts",
      "requestLog.ts",
      "scanFailureStreak.ts",
      "identificationCache.ts",
      "brandSearchQuery.ts",
      "flipScore.ts",
      "calculateMScore.ts",
    ]) {
      ok(existsSync(path.join(root, "_shared", shared)), shared);
    }
  });
});
