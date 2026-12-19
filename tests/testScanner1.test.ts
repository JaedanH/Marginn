import { describe, test } from "node:test";
import { equal, ok } from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { applyRefineBrand, brandFromOcrText, canonicalBrand, mergeBrandEvidence, shouldRefineBrand } from "../supabase/functions/test-scanner-1/brandNormalise.ts";
import { toolInputFromMessage } from "../supabase/functions/test-scanner-1/identifyStream.ts";
import { averageHashFromGray8x8, hammingDistanceHex, normalisePhash } from "../supabase/functions/test-scanner-1/phash.ts";
import { relevantBrowsePrices, resolveFastResale, whitelistPriceBand } from "../supabase/functions/test-scanner-1/pricingMath.ts";
import { IDENTIFY_PROMPT } from "../supabase/functions/test-scanner-1/identifySchema.ts";
import { createIdentifySseParser, parseIdentifyPayload, readIdentifyStream } from "../supabase/functions/test-scanner-1/identifyStream.ts";
import { buildFastSearchQuery, computeItemBucket, correctItemType, isWeakSearchQuery, itemTypeFromText, needsSecondPass, normaliseItemBucket, primaryItemType, stripPlaceholderQuery } from "../supabase/functions/test-scanner-1/query.ts";
import { thinkingCannotBeDisabled, thinkingParamForModel } from "../supabase/functions/test-scanner-1/thinkingPolicy.ts";
import { buildIdentifyRequest } from "../supabase/functions/test-scanner-1/identifyRequest.ts";
import { settleBackground } from "../supabase/functions/test-scanner-1/backgroundTask.ts";
import { quotaPlanKind, scanQuotaBlock } from "../supabase/functions/test-scanner-1/quota.ts";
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

  test("asks for a second pass only when the brand is missing or contradicted", () => {
    equal(needsSecondPass({
      brand: "Le Creuset",
      brandConfidence: 0.55,
      searchQuery: "Le Creuset casserole dish",
      ocrBrand: "",
    }), false);
    equal(needsSecondPass({
      brand: "Unknown",
      brandConfidence: 0.2,
      searchQuery: "casserole dish",
      ocrBrand: "",
    }), false);
    equal(needsSecondPass({
      brand: "Unknown",
      brandConfidence: 0.2,
      searchQuery: "casserole dish",
      ocrBrand: "Le Creuset",
    }), true);
    equal(needsSecondPass({
      brand: "Makita",
      brandConfidence: 0.4,
      searchQuery: "Makita drill",
      ocrBrand: "",
    }), true);
    equal(needsSecondPass({
      brand: "Barbour",
      brandConfidence: 0.91,
      searchQuery: "Barbour wax jacket",
      ocrBrand: "Barbour",
    }), false);
  });

  test("maps item_type_bucket onto the live HIGH MED LOW check", () => {
    equal(normaliseItemBucket("jacket"), "MED");
    equal(normaliseItemBucket("high"), "HIGH");
    equal(normaliseItemBucket("LOW"), "LOW");
    equal(normaliseItemBucket(""), "MED");
    equal(normaliseItemBucket("MED"), "MED");
    equal(computeItemBucket({ brand: "Barbour", itemType: "jacket", brandTier: "B", modelBucket: "MED" }), "HIGH");
    equal(computeItemBucket({ brand: "Unknown", itemType: "t-shirt", brandTier: "", modelBucket: "MED" }), "LOW");
    equal(computeItemBucket({ brand: "Unknown", itemType: "puffer jacket", brandTier: "", modelBucket: "MED" }), "MED");
    equal(computeItemBucket({ brand: "Unknown", itemType: "overcoat", brandTier: "", modelBucket: null }), "MED");
    equal(computeItemBucket({ brand: "Zara", itemType: "dress", brandTier: "C", modelBucket: "MED" }), "MED");
    equal(correctItemType("drill", "Stanley", "STANLEY bottle"), "bottle");
  });

  test("tells the model that item_type_bucket is HIGH, MED or LOW", () => {
    ok(IDENTIFY_PROMPT.includes("item_type_bucket is HIGH, MED, or LOW."));
    ok(IDENTIFY_PROMPT.includes("polo shirt"));
  });

  test("keeps one item type when the model mixes garment names", () => {
    equal(primaryItemType("blazer dress jacket"), "jacket");
    const query = buildFastSearchQuery({
      brand: "Reiss",
      brandTrusted: true,
      productLine: "",
      itemType: "blazer dress jacket",
      colour: "black",
      material: "",
      modelQuery: "Reiss blazer dress jacket",
    });
    ok(query.toLowerCase().includes("jacket"));
    ok(!query.toLowerCase().includes("dress"));
    ok(!query.toLowerCase().includes("blazer"));
  });

  test("keeps polo shirt and blazer dress as the item type", () => {
    equal(primaryItemType("polo shirt"), "polo shirt");
    equal(primaryItemType("blazer dress"), "blazer dress");
    const polo = buildFastSearchQuery({
      brand: "Ralph Lauren",
      brandTrusted: true,
      productLine: "",
      itemType: "polo shirt",
      colour: "navy",
      material: "",
      modelQuery: "Ralph Lauren polo shirt",
    });
    ok(polo.toLowerCase().includes("polo"));
    ok(polo.toLowerCase().includes("shirt"));
    const blazerDress = buildFastSearchQuery({
      brand: "Zara",
      brandTrusted: true,
      productLine: "",
      itemType: "blazer dress",
      colour: "black",
      material: "",
      modelQuery: "Zara blazer dress",
    });
    ok(blazerDress.toLowerCase().includes("blazer"));
    ok(blazerDress.toLowerCase().includes("dress"));
  });

  test("strips Unknown, Unbranded and None from every query", () => {
    for (const modelQuery of [
      "Unknown navy blue coat",
      "Unknown Blue and white dress",
      "Unbranded navy coat",
      "None blue dress",
    ]) {
      const query = buildFastSearchQuery({
        brand: modelQuery.split(" ")[0]!,
        brandTrusted: false,
        productLine: "",
        itemType: modelQuery.toLowerCase().includes("dress") ? "dress" : "coat",
        colour: "",
        material: "",
        modelQuery,
      });
      ok(!/\b(unknown|unbranded|none)\b/i.test(query), query);
      ok(!/\b(unknown|unbranded|none)\b/i.test(stripPlaceholderQuery(modelQuery)));
    }
  });

  test("unbranded queries never start with Unknown", () => {
    const query = buildFastSearchQuery({
      brand: "Unknown",
      brandTrusted: false,
      productLine: "",
      itemType: "trousers",
      colour: "Black",
      material: "",
      modelQuery: "Unknown trousers Black high waisted tapered",
    });
    ok(!query.toLowerCase().includes("unknown"));
    ok(query.toLowerCase().includes("black"));
    ok(query.toLowerCase().includes("trousers"));
  });

  test("guesses a resale item type from OCR text", () => {
    equal(itemTypeFromText("LE CREUSET casserole 22"), "casserole");
    equal(itemTypeFromText("Barbour wax jacket"), "jacket");
  });

  test("keeps the brand, model number, and item type", () => {
    const leCreuset = buildFastSearchQuery({
      brand: "Le Creuset",
      brandTrusted: false,
      productLine: "",
      itemType: "casserole dish",
      colour: "orange",
      material: "(likely stoneware)",
      modelQuery: "orange casserole",
    });
    ok(leCreuset.toLowerCase().startsWith("le creuset"));
    ok(leCreuset.toLowerCase().includes("casserole"));

    const makita = buildFastSearchQuery({
      brand: "Makita",
      brandTrusted: false,
      productLine: "",
      itemType: "drill",
      colour: "teal",
      material: "",
      modelQuery: "cordless drill",
    });
    ok(makita.toLowerCase().startsWith("makita"));

    const pyrex = buildFastSearchQuery({
      brand: "Pyrex",
      brandTrusted: true,
      productLine: "",
      itemType: "jug",
      colour: "",
      material: "glass",
      modelQuery: "glass jug",
    });
    ok(pyrex.toLowerCase().startsWith("pyrex"));

    const jeans = buildFastSearchQuery({
      brand: "Levi's",
      brandTrusted: true,
      productLine: "501",
      itemType: "jeans",
      colour: "blue",
      material: "denim",
      modelQuery: "blue jeans",
    });
    ok(jeans.includes("501"));
    ok(jeans.toLowerCase().includes("jeans"));

    const jacket = buildFastSearchQuery({
      brand: "Barbour",
      brandTrusted: true,
      productLine: "",
      itemType: "jacket",
      colour: "green",
      material: "waxed cotton",
      modelQuery: "Barbour green and",
    });
    ok(jacket.toLowerCase().includes("jacket"));
    ok(!/\b(and|with|of)$/i.test(jacket));
  });

  test("strips parenthetical guesses and the word Unknown", () => {
    const query = buildFastSearchQuery({
      brand: "Pyrex",
      brandTrusted: true,
      productLine: "",
      itemType: "mixing bowl",
      colour: "clear",
      material: "(likely glass)",
      modelQuery: "Pyrex Unknown mixing bowl (likely glass)",
    });
    ok(query.toLowerCase().includes("pyrex"));
    ok(!query.toLowerCase().includes("unknown"));
    ok(!query.includes("("));
  });
});

describe("fast scanner brand cues", () => {
  test("reads Le Creuset and Next from label text", () => {
    equal(brandFromOcrText("LE CREUSET FRANCE 22").brand, "Le Creuset");
    equal(brandFromOcrText("NEXT UK size 12").brand, "Next");
    equal(brandFromOcrText("MAKITA 18V").brand, "Makita");
    equal(brandFromOcrText("PYREX").brand, "Pyrex");
    equal(brandFromOcrText("PRIMARK size 12").brand, "Primark");
    equal(brandFromOcrText("ZARA WOMAN").brand, "Zara");
    equal(brandFromOcrText("GEORGE AT ASDA").brand, "George");
    equal(brandFromOcrText("PAUL COSTELLOE").brand, "Paul Costelloe");
    equal(brandFromOcrText("MAKITA").brand, "Makita");
    equal(brandFromOcrText("ZARAWOMAN").brand, "");
    equal(brandFromOcrText("GEORGE AT ASDA").brand, "George");
    equal(brandFromOcrText("PAUL COSTELLOE LONDON").brand, "Paul Costelloe");
    equal(brandFromOcrText("RADLEY LONDON").brand, "Radley");
    equal(brandFromOcrText("ZARA WOMAN").brand, "Zara");
    equal(brandFromOcrText("NEXT UK").brand, "Next");
    equal(canonicalBrand("Levi Strauss & Co."), "Levi's");
    equal(canonicalBrand("Ralph Lauren Corporation"), "Ralph Lauren");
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

  test("does not let the generic OCR word Animal beat Zara", () => {
    const catalogue = [{ brand_name: "Animal" }, { brand_name: "Zara" }];
    equal(brandFromOcrText("ZARA WOMAN ANIMAL PRINT", catalogue).brand, "Animal");
    const merged = mergeBrandEvidence({
      modelBrand: "Zara",
      modelConfidence: 0.86,
      ocrBrand: "Animal",
      ocrConfidence: 0.84,
      logoBrand: "",
      logoConfidence: 0,
      catalogue,
    });
    equal(merged.brand, "Zara");
    equal(merged.source, "model");
  });

  test("recovers Makita from OCR when the model misses it", () => {
    const ocr = brandFromOcrText("MAKITA 18V drill", []);
    equal(ocr.brand, "Makita");
    const merged = mergeBrandEvidence({
      modelBrand: "Unknown",
      modelConfidence: 0.2,
      ocrBrand: ocr.brand,
      ocrConfidence: ocr.confidence,
      logoBrand: "",
      logoConfidence: 0,
    });
    equal(merged.brand, "Makita");
    equal(merged.source, "ocr");
  });

  test("keeps a mid-confidence model brand that the 0.85 gate used to drop", () => {
    const merged = mergeBrandEvidence({
      modelBrand: "Barbour",
      modelConfidence: 0.62,
      ocrBrand: "",
      ocrConfidence: 0,
      logoBrand: "",
      logoConfidence: 0,
    });
    equal(merged.brand, "Barbour");
    equal(merged.source, "model");
  });

  test("drops a model brand below 0.55", () => {
    const merged = mergeBrandEvidence({
      modelBrand: "Radley",
      modelConfidence: 0.4,
      ocrBrand: "",
      ocrConfidence: 0,
      logoBrand: "",
      logoConfidence: 0,
    });
    equal(merged.brand, "");
    equal(merged.source, "none");
  });

  test("OCR finds Primark without a catalogue row, which v4 could not", () => {
    equal(brandFromOcrText("PRIMARK size 12", []).brand, "Primark");
    const merged = mergeBrandEvidence({
      modelBrand: "Unknown",
      modelConfidence: 0.2,
      ocrBrand: "Primark",
      ocrConfidence: 0.84,
      logoBrand: "",
      logoConfidence: 0,
    });
    equal(merged.brand, "Primark");
  });

  test("rejects an OCR-only Rapha brand on a handbag", () => {
    const merged = mergeBrandEvidence({
      modelBrand: "Unknown",
      modelConfidence: 0.2,
      ocrBrand: "Rapha",
      ocrConfidence: 0.84,
      logoBrand: "",
      logoConfidence: 0,
      itemType: "handbag",
      ocrExact: true,
    });
    equal(merged.brand, "");
  });

  test("OCR Primark wins over a weaker logo guess", () => {
    const merged = mergeBrandEvidence({
      modelBrand: "Unknown",
      modelConfidence: 0.2,
      ocrBrand: "Primark",
      ocrConfidence: 0.84,
      logoBrand: "Nike",
      logoConfidence: 0.72,
    });
    equal(merged.brand, "Primark");
    equal(merged.source, "ocr");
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
    equal(quotaPlanKind("drop_in"), "drop_in");
    equal(quotaPlanKind("pro"), "unlimited");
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

  test("drops listings that do not mention the brand before taking a median", () => {
    const prices = relevantBrowsePrices([
      { title: "Polo Ralph Lauren polo shirt", price: 45 },
      { title: "Polo Ralph Lauren custom fit", price: 55 },
      { title: "Ralph Lauren polo navy", price: 50 },
      { title: "plain polo shirt", price: 8 },
      { title: "kids polo", price: 6 },
    ], "Ralph Lauren", "polo shirt");
    ok(prices.every((price) => price >= 45));
  });

  test("keeps Polo Ralph Lauren and Le Creuset comps off cheap unrelated listings", () => {
    const polo = relevantBrowsePrices([
      { title: "Polo Ralph Lauren custom fit polo shirt", price: 48 },
      { title: "Ralph Lauren polo shirt navy", price: 55 },
      { title: "Polo Ralph Lauren mesh polo", price: 62 },
      { title: "plain polo shirt", price: 8 },
      { title: "Ralph Lauren damaged polo hole", price: 9, condition: "damaged" },
    ], "Ralph Lauren", "polo shirt", "GOOD");
    ok(polo.length >= 3);
    ok(polo.every((price) => price >= 48));

    const dish = relevantBrowsePrices([
      { title: "Le Creuset casserole dish 22cm", price: 95 },
      { title: "Le Creuset cast iron casserole", price: 110 },
      { title: "Le Creuset round casserole orange", price: 120 },
      { title: "Le Creuset lid only", price: 18 },
      { title: "generic casserole dish", price: 12 },
    ], "Le Creuset", "casserole dish", "GOOD");
    ok(dish.length >= 3);
    ok(dish.every((price) => price >= 95));

    const noLots = relevantBrowsePrices([
      { title: "Le Creuset casserole dish 22cm", price: 110 },
      { title: "Le Creuset casserole orange", price: 120 },
      { title: "Le Creuset round casserole", price: 105 },
      { title: "Le Creuset lid only", price: 18 },
      { title: "Le Creuset job lot of lids", price: 25 },
    ], "Le Creuset", "casserole dish", "GOOD");
    ok(noLots.length >= 3);
  });
});

const TOOL_JSON =
  '{"brand_name":"Nike","brand_confidence":0.91,"item_type":"trainers","product_line":"Air Max","colour":"white","condition_grade":"GOOD","item_type_bucket":"MED","visible_text":"NIKE AIR"}';

function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function toolStream(options: { trailingNewline: boolean }): string {
  const body = [
    sse("message_start", { type: "message_start", message: { id: "msg_1", content: [] } }),
    sse("content_block_start", {
      type: "content_block_start",
      index: 0,
      content_block: { type: "tool_use", id: "toolu_1", name: "identify_item", input: {} },
    }),
    sse("ping", { type: "ping" }),
    sse("content_block_delta", {
      type: "content_block_delta",
      index: 0,
      delta: { type: "input_json_delta", partial_json: TOOL_JSON.slice(0, 40) },
    }),
    sse("content_block_delta", {
      type: "content_block_delta",
      index: 1,
      delta: { type: "text_delta", text: "ignore this text" },
    }),
    sse("content_block_delta", {
      type: "content_block_delta",
      index: 0,
      delta: { type: "input_json_delta", partial_json: TOOL_JSON.slice(40) },
    }),
    sse("content_block_stop", { type: "content_block_stop", index: 0 }),
    sse("message_delta", { type: "message_delta", delta: { stop_reason: "tool_use" } }),
    `event: message_stop\ndata: ${JSON.stringify({ type: "message_stop" })}`,
  ].join("");
  return options.trailingNewline ? `${body}\n` : body;
}

describe("Test Scanner 1 second pass", () => {
  test("never blanks a named brand and only replaces it at higher confidence", () => {
    equal(applyRefineBrand({
      currentBrand: "Ralph Lauren",
      currentConfidence: 0.7,
      nextBrand: "Unknown",
      nextConfidence: 0.2,
    }).brand, "Ralph Lauren");
    equal(applyRefineBrand({
      currentBrand: "Unknown",
      currentConfidence: 0.2,
      nextBrand: "Primark",
      nextConfidence: 0.8,
    }).brand, "Primark");
    equal(applyRefineBrand({
      currentBrand: "Next",
      currentConfidence: 0.6,
      nextBrand: "Zara",
      nextConfidence: 0.55,
    }).brand, "Next");
    equal(applyRefineBrand({
      currentBrand: "Next",
      currentConfidence: 0.6,
      nextBrand: "Zara",
      nextConfidence: 0.9,
    }).brand, "Zara");
    equal(shouldRefineBrand("Barbour", 0.9), false);
    equal(shouldRefineBrand("Unknown", 0.2), true);
    equal(shouldRefineBrand("Uniqlo", 0.7), true);
  });
});

describe("Test Scanner 1 bucket parse", () => {
  test("reads HIGH from a realistic Haiku tool output for Barbour", () => {
    const input = toolInputFromMessage({
      content: [{
        type: "tool_use",
        name: "identify_item",
        input: {
          brand_name: "Barbour",
          brand_confidence: 0.91,
          product_line: "Liddesdale",
          item_type: "jacket",
          colour: "olive",
          item_type_bucket: "HIGH",
        },
      }],
    });
    equal(input?.brand_name, "Barbour");
    equal(normaliseItemBucket(input?.item_type_bucket), "HIGH");
    equal(computeItemBucket({
      brand: String(input?.brand_name ?? ""),
      itemType: String(input?.item_type ?? ""),
      modelBucket: "MED",
    }), "HIGH");
  });

  test("a parsed unbranded tee with model MED resolves to LOW", () => {
    const parsed = parseIdentifyPayload(JSON.stringify({
      brand_name: "Unknown",
      brand_confidence: 0.2,
      product_line: "",
      item_type: "t-shirt",
      colour: "white",
      item_type_bucket: "MED",
    }));
    equal(computeItemBucket({
      brand: String(parsed.brand_name ?? ""),
      itemType: String(parsed.item_type ?? ""),
      modelBucket: parsed.item_type_bucket,
    }), "LOW");
  });
});

describe("Test Scanner 1 background save", () => {
  test("a Supabase-style thenable can be scheduled without catch()", async () => {
    let ran = false;
    const thenable = {
      then(resolve: (value: unknown) => void) {
        ran = true;
        resolve({ error: null });
      },
    };
    equal(typeof (thenable as { catch?: unknown }).catch, "undefined");
    await settleBackground(thenable);
    equal(ran, true);
  });
});

describe("Test Scanner 1 request shape", () => {
  test("forces the identify tool for Haiku and never forces it for Sonnet 5.5", () => {
    const haiku = buildIdentifyRequest({ model: "claude-haiku-5-5", content: [], stream: true });
    equal(haiku.max_tokens, 200);
    equal((haiku.tool_choice as { type?: string }).type, "tool");
    const sonnet = buildIdentifyRequest({ model: "claude-sonnet-5-5", content: [], stream: true });
    equal(sonnet.tool_choice, undefined);
    equal(sonnet.tools, undefined);
    ok(!JSON.stringify(sonnet).includes('"type":"tool"'));
    ok(!JSON.stringify(sonnet).includes('"type":"any"'));
  });
});

describe("Test Scanner 1 thinking policy", () => {
  test("omits thinking for Sonnet 5.5 and when the API rejects disabled thinking", () => {
    equal(thinkingParamForModel("claude-sonnet-5-5"), undefined);
    equal(thinkingParamForModel("claude-haiku-5-5")?.type, "disabled");
    equal(thinkingCannotBeDisabled("thinking cannot be disabled that way"), true);
    equal(thinkingParamForModel("claude-haiku-5-5", "thinking cannot be disabled that way"), undefined);
  });
});

describe("Test Scanner 1 tool stream", () => {
  test("reads forced tool_use JSON when the last SSE line has no trailing newline", () => {
    const parser = createIdentifySseParser();
    parser.push(toolStream({ trailingNewline: false }));
    const result = parser.finish();
    equal(result.toolInput?.brand_name, "Nike");
    equal(result.toolInput?.item_type, "trainers");
    equal(result.text, TOOL_JSON);
    ok(!result.text.includes("ignore this text"));
  });

  test("treats a max_tokens stop as an incomplete identify answer", () => {
    const parser = createIdentifySseParser();
    parser.push(`data: ${JSON.stringify({
      type: "content_block_start",
      index: 0,
      content_block: { type: "tool_use", input: {} },
    })}\n`);
    parser.push(`data: ${JSON.stringify({
      type: "content_block_delta",
      index: 0,
      delta: { type: "input_json_delta", partial_json: "{\"b\":\"Barbour\",\"c\":0.91" },
    })}\n`);
    parser.push(`data: ${JSON.stringify({
      type: "message_delta",
      delta: { stop_reason: "max_tokens" },
      usage: { output_tokens: 80 },
    })}\n`);
    const result = parser.finish();
    equal(result.stopReason, "max_tokens");
    equal(result.toolInput?.t, undefined);
  });

  test("reads cache and token counts from the identify stream", () => {
    const parser = createIdentifySseParser();
    parser.push(`data: ${JSON.stringify({
      type: "message_start",
      message: { usage: { input_tokens: 420, cache_read_input_tokens: 180, cache_creation_input_tokens: 0 } },
    })}\n`);
    parser.push(`data: ${JSON.stringify({ type: "message_delta", usage: { output_tokens: 36 } })}\n`);
    const result = parser.finish();
    equal(result.usage.inputTokens, 420);
    equal(result.usage.cacheReadTokens, 180);
    equal(result.usage.outputTokens, 36);
  });

  test("joins SSE events that are split mid-line across chunks", () => {
    const wire = toolStream({ trailingNewline: true });
    const parser = createIdentifySseParser();
    parser.push(wire.slice(0, 17));
    parser.push(wire.slice(17, 80));
    parser.push(wire.slice(80, 141));
    parser.push(wire.slice(141));
    const result = parser.finish();
    equal(result.toolInput?.product_line, "Air Max");
    equal(result.toolInput?.visible_text, "NIKE AIR");
  });

  test("repairs tool JSON that lost its closing brace", () => {
    const parsed = parseIdentifyPayload(TOOL_JSON.slice(0, -1));
    equal(parsed.brand_name, "Nike");
    equal(parsed.item_type_bucket, "MED");
  });

  test("readIdentifyStream flushes a final chunk with no newline", async () => {
    const bytes = new TextEncoder().encode(toolStream({ trailingNewline: false }));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 25));
        controller.enqueue(bytes.slice(25));
        controller.close();
      },
    });
    const result = await readIdentifyStream(stream, 1000);
    equal(result.toolInput?.brand_name, "Nike");
  });
});

describe("Test Scanner 1 deploy bundle", () => {
  test("entrypoint resolves every relative import inside the function folder", () => {
    const root = path.join("supabase", "functions", "test-scanner-1");
    const entry = readFileSync(path.join(root, "index.ts"), "utf8");
    ok(entry.includes('claude-haiku-5-5'));
    ok(entry.includes("TEST_SCANNER_MODEL"));
    ok(entry.includes("TEST_SCANNER_SECOND_PASS_MODEL"));
    ok(entry.includes("quota_counted"));
    ok(entry.includes("consume_scan_quota"));
    ok(entry.includes("scanQuotaBlock"));
    ok(entry.includes("TEST_SCANNER_HEDGE_MODEL"));
    ok(readFileSync(path.join(root, "identifyRequest.ts"), "utf8").includes("identify_item"));
    ok(existsSync(path.join(root, "identifyStream.ts")));
    ok(existsSync(path.join(root, "thinkingPolicy.ts")));
    ok(existsSync(path.join(root, "identifyRequest.ts")));
    ok(existsSync(path.join(root, "backgroundTask.ts")));
    ok(entry.includes("identify_winner"));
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
    ok(existsSync(path.join(root, "jwtLocal.ts")));
    ok(existsSync(path.join(root, "imagePrep.ts")));
    ok(entry.includes("close()"));
    ok(entry.includes("brand_confidence"));
  });
});

describe("Test Scanner 1 NDJSON refine", () => {
  test("client handles complete before a later refine event", () => {
    const reader = readFileSync(path.join("src", "lib", "scanEdgeResponse.ts"), "utf8");
    const page = readFileSync(path.join("src", "pages", "scan", "page.tsx"), "utf8");
    ok(reader.includes('obj.event === "refine"'));
    ok(reader.includes("cbs.onComplete"));
    ok(page.includes("onRefine"));
    ok(page.includes("onComplete"));
  });
});
