import { describe, test } from "node:test";
import { equal, ok } from "node:assert/strict";
import {
  BRAND_TRUST_CONFIDENCE,
  buildPricingSearch,
  displayBrand,
  isPlaceholderBrand,
  productLineFromText,
  shopPricingQuery,
} from "../supabase/functions/_shared/brandSearchQuery.ts";

describe("unbranded pricing query", () => {
  test("description text plus (brand unclear) is not the brand and is not the whole query", () => {
    const search = buildPricingSearch({
      brand_name: "womens vintage jacket (brand unclear)",
      brand_confidence: 0.2,
      item_type: "jacket",
      colour: "green",
      gender: "womens",
      style: "vintage",
      category: "outerwear",
    });
    equal(search.brand, "");
    equal(search.brandGuess, "");
    equal(search.brandNeedsCheck, false);
    ok(!search.query.toLowerCase().includes("brand unclear"));
    ok(!search.query.includes("("));
    ok(search.query.toLowerCase().includes("jacket"));
    ok(search.query.toLowerCase().includes("green"));
    equal(displayBrand({ brand_name: "womens vintage jacket (brand unclear)", item_type: "jacket" }), "Unknown brand");
    equal(isPlaceholderBrand("Unknown Brand"), true);
  });

  test("a real unknown brand still searches by type and attributes", () => {
    const search = buildPricingSearch({
      brand_name: "Unknown",
      brand_confidence: 0,
      item_type: "wool coat",
      colour: "navy",
      gender: "womens",
    });
    equal(search.brand, "");
    equal(search.query, "navy wool coat womens");
  });
});

describe("low-confidence brand and model names", () => {
  test("a 0.55 brand read is kept for staff and left out of the price query", () => {
    ok(0.55 < BRAND_TRUST_CONFIDENCE);
    const search = buildPricingSearch({
      brand_name: "Lulu Guinness",
      brand_confidence: 0.55,
      item_type: "bag",
      colour: "black",
    });
    equal(search.brand, "");
    equal(search.brandGuess, "Lulu Guinness");
    equal(search.brandNeedsCheck, true);
    ok(!search.query.includes("Lulu"));
    ok(search.query.includes("bag"));
    equal(displayBrand({ brand_name: "Lulu Guinness", brand_confidence: 0.55, item_type: "bag" }), "Lulu Guinness");
  });

  test("a trusted brand stays in the query", () => {
    const search = buildPricingSearch({
      brand_name: "Paul Costelloe",
      brand_confidence: 0.91,
      item_type: "bag",
    });
    equal(search.brand, "Paul Costelloe");
    equal(search.brandNeedsCheck, false);
    ok(search.query.startsWith("Paul Costelloe"));
  });

  test("1460 and 501 stay in the query when the model name was recognised", () => {
    const boot = buildPricingSearch({
      brand_name: "Dr Martens",
      brand_confidence: 0.93,
      product_line: "1460",
      item_type: "Snow Boot",
    });
    equal(boot.productLine, "1460");
    ok(boot.query.includes("1460"));
    ok(boot.query.includes("Dr Martens"));
    ok(boot.query.toLowerCase().includes("snow boot"));

    const jeans = buildPricingSearch({
      brand_name: "Levi's",
      brand_confidence: 0.9,
      item_type: "501 jeans",
    });
    equal(jeans.productLine, "501");
    ok(jeans.query.includes("501"));
    ok(jeans.query.includes("jeans"));
    equal(productLineFromText("Dr Martens 1460 UK 8"), "1460");
  });

  test("a stored guess is not promoted back into the brand query", () => {
    const search = buildPricingSearch({
      brand_name: "Unknown",
      brand_guess: "Lulu Guinness",
      brand_confidence: 0.95,
      item_type: "bag",
    });
    equal(search.brand, "");
    equal(search.brandNeedsCheck, true);
    ok(!search.query.includes("Lulu"));
  });

  test("a trusted brand saved with the same guess stays in the query", () => {
    const search = buildPricingSearch({
      brand_name: "Paul Costelloe",
      brand_guess: "Paul Costelloe",
      brand_confidence: 0.91,
      product_line: "bag",
      item_type: "bag",
    });
    equal(search.brand, "Paul Costelloe");
    equal(search.brandNeedsCheck, false);
    ok(search.query.startsWith("Paul Costelloe"));
  });
});

describe("shop floor query", () => {
  test("an unconfirmed brand is omitted and the model name is kept", () => {
    equal(shopPricingQuery({
      brand: "Lulu Guinness",
      brandConfirmed: false,
      productLine: "1460",
      categoryLabel: "Boots",
      style: "",
      material: "leather",
    }), "1460 Boots leather");
  });
});
