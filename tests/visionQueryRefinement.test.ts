import { describe, test } from "node:test";
import { equal, ok } from "node:assert/strict";
import {
  isRejectedVisionLabel,
  mergeVisionSearchQuery,
  searchQueryStrength,
  specificVisionTokens,
} from "../supabase/functions/analyse-item/_shared/visionQueryMerge.ts";

describe("Vision label rejection", () => {
  test("single-word and generic labels are rejected", () => {
    for (const label of [
      "Pocket",
      "Coat",
      "woolen",
      "earthenware",
      "porcelain",
      "Vinted",
      "eBay",
      "Depop",
      "textile",
      "sleeve",
    ]) {
      equal(isRejectedVisionLabel(label), true, label);
    }
  });

  test("marketplace watermarks and brand-plus-generic labels stay rejected", () => {
    equal(isRejectedVisionLabel("Barbour Pocket", "Barbour"), true);
    equal(isRejectedVisionLabel("Levi's Pocket", "Levi's"), true);
    equal(isRejectedVisionLabel("tote Bag"), true);
    equal(isRejectedVisionLabel("Vinted listing"), true);
  });

  test("brand, model, or material plus item type is specific", () => {
    ok(specificVisionTokens("Barbour International wax jacket", "Barbour").length > 0);
    ok(specificVisionTokens("Levi's 501 jeans", "Levi's").length > 0);
    ok(specificVisionTokens("wool coat").length > 0);
    equal(isRejectedVisionLabel("Barbour International wax jacket", "Barbour"), false);
  });
});

describe("Vision must not weaken the marketplace query", () => {
  test("Barbour Pocket does not replace a waxed-jacket query", () => {
    const merged = mergeVisionSearchQuery({
      originalQuery: "Barbour waxed jacket",
      detectedBrand: "Barbour",
      visionLabel: "Barbour Pocket",
    });
    equal(merged.searchQuery, "Barbour waxed jacket");
    equal(merged.refined, false);
  });

  test("Levi's Pocket does not replace 501 jeans", () => {
    const merged = mergeVisionSearchQuery({
      originalQuery: "Levi's 501 jeans",
      detectedBrand: "Levi's",
      visionLabel: "Levi's Pocket",
    });
    equal(merged.searchQuery, "Levi's 501 jeans");
    equal(merged.refined, false);
    ok(merged.searchQuery.includes("501"));
  });

  test("generic Vision words keep the original category query", () => {
    for (const [original, label] of [
      ["wool coat navy", "Coat"],
      ["wool coat navy", "woolen"],
      ["Le Creuset casserole dish", "earthenware"],
      ["Next floral dress", "porcelain"],
      ["canvas tote bag", "tote Bag"],
      ["Barbour wax jacket", "Vinted"],
    ] as const) {
      const merged = mergeVisionSearchQuery({
        originalQuery: original,
        detectedBrand: original.split(" ")[0] ?? "",
        visionLabel: label,
      });
      equal(merged.searchQuery, original, label);
      equal(merged.refined, false, label);
    }
  });

  test("detected brands Le Creuset and Next stay in the query", () => {
    const creuset = mergeVisionSearchQuery({
      originalQuery: "Le Creuset casserole dish",
      detectedBrand: "Le Creuset",
      visionLabel: "earthenware",
    });
    equal(creuset.searchQuery.includes("Le Creuset"), true);

    const next = mergeVisionSearchQuery({
      originalQuery: "Next floral dress",
      detectedBrand: "Next",
      visionLabel: "porcelain",
    });
    equal(next.searchQuery.includes("Next"), true);
  });

  test("Vision cannot relabel a George item as Levi's from a web label", () => {
    const merged = mergeVisionSearchQuery({
      originalQuery: "George hoodie",
      detectedBrand: "George",
      visionLabel: "Levi's 501 jeans",
      visionConfidence: 0.92,
    });
    equal(merged.searchQuery.includes("George"), true);
    equal(merged.searchQuery.toLowerCase().includes("levi"), false);
    equal(merged.refined, false);
  });

  test("higher-confidence logo evidence may override the detected brand", () => {
    const merged = mergeVisionSearchQuery({
      originalQuery: "hoodie",
      detectedBrand: "George",
      detectedBrandConfidence: 0.55,
      visionLabel: "Levi's 501 jeans",
      visionLogoBrand: "Levi's",
      visionLogoConfidence: 0.91,
    });
    equal(merged.searchQuery.includes("Levi's"), true);
  });

  test("weaker logo evidence cannot override the detected brand", () => {
    const merged = mergeVisionSearchQuery({
      originalQuery: "George hoodie",
      detectedBrand: "George",
      detectedBrandConfidence: 0.88,
      visionLabel: "Levi's hoodie",
      visionLogoBrand: "Levi's",
      visionLogoConfidence: 0.72,
    });
    equal(merged.searchQuery.includes("George"), true);
    equal(merged.searchQuery.toLowerCase().includes("levi"), false);
  });

  test("specific Vision labels may be added when they strengthen the query", () => {
    const merged = mergeVisionSearchQuery({
      originalQuery: "Barbour jacket",
      detectedBrand: "Barbour",
      visionLabel: "Barbour International wax jacket",
    });
    ok(merged.searchQuery.includes("Barbour"));
    ok(merged.searchQuery.toLowerCase().includes("jacket"));
    ok(searchQueryStrength(merged.searchQuery, "Barbour") >= searchQueryStrength("Barbour jacket", "Barbour"));
  });

  test("a stronger original query is never replaced by a weaker Vision query", () => {
    const original = "Dr Martens 1460 boot";
    const merged = mergeVisionSearchQuery({
      originalQuery: original,
      detectedBrand: "Dr Martens",
      visionLabel: "boot",
    });
    equal(merged.searchQuery, original);
    ok(searchQueryStrength(original, "Dr Martens") > searchQueryStrength("boot", "Dr Martens"));
  });
});
