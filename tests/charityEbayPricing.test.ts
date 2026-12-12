import { describe, test } from "node:test";
import { deepEqual, equal, ok } from "node:assert/strict";
import {
  CHARITY_FETCH_BUDGET_MS,
  CHARITY_MAX_PAGES,
  CHARITY_PAGE_LIMIT,
  CHARITY_PAGE_TIMEOUT_MS,
  CHARITY_SAMPLE_TARGET,
  browseSearchParams,
  collectCharitySample,
  estimatedSoldGbp,
  isBrandNewListing,
  isBundleListing,
  isKidsListing,
  parseBrowseListing,
  queryIsAdultClothing,
  quoteCharityBrowse,
  selectCharityListings,
  summariseAskingPrices,
  type BrowseListing,
} from "../supabase/functions/_shared/charityEbayPricing.ts";

function listing(title: string, price: number, condition: string | null = "Pre-owned"): BrowseListing {
  return { title, price, condition };
}

describe("ebay-browse sample size", () => {
  test("asks Browse for 50 listings per page, not 20, and caps the kept sample at 50", () => {
    equal(CHARITY_PAGE_LIMIT, 50);
    equal(CHARITY_SAMPLE_TARGET, 50);
    equal(CHARITY_MAX_PAGES, 2);
    ok(CHARITY_FETCH_BUDGET_MS <= 12000);
    ok(CHARITY_PAGE_TIMEOUT_MS <= 8000);
    const params = browseSearchParams("Zara wool coat", 0, CHARITY_PAGE_LIMIT);
    equal(params.get("limit"), "50");
    equal(params.get("q"), "Zara wool coat");
    ok(String(params.get("filter")).includes("conditions:{USED}"));
    ok(!String(params.get("filter")).includes("USED_GOOD"));
    ok(!String(params.get("filter")).includes("NEW"));
  });

  test("a BNWT query switches the Browse condition filter to new", () => {
    const params = browseSearchParams("BNWT Barbour jacket", 50, 50);
    equal(params.get("offset"), "50");
    ok(String(params.get("filter")).includes("conditions:{NEW}"));
    ok(!String(params.get("filter")).includes("USED"));
  });

  test("fills 50 pre-owned adult listings from a second page when the first page is mostly kids and BNWT", async () => {
    const calls: Array<{ offset: number; limit: number }> = [];
    const junk = [
      ...Array.from({ length: 20 }, (_, index) => listing(`ZARA NEW wool coat ${index} BNWT`, 120, "New")),
      ...Array.from({ length: 15 }, () => listing("Next Kids wool coat 13-14Y", 20)),
    ];
    const used = Array.from({ length: 50 }, (_, index) => listing(`Zara wool coat size ${index}`, 51));
    const sample = await collectCharitySample("Zara wool coat", ({ offset, limit }) => {
      calls.push({ offset, limit });
      const pool = [...junk, ...used];
      return Promise.resolve({
        total: pool.length,
        items: pool.slice(offset, offset + limit),
        seen: Math.min(limit, Math.max(0, pool.length - offset)),
      });
    });
    equal(calls.length, 2);
    equal(calls[0]?.limit, 50);
    equal(calls[1]?.offset, 50);
    equal(sample.listings.length, 50);
    ok(sample.listings.every((item) => item.price === 51));
    const quote = quoteCharityBrowse({
      mode: "production",
      query: "Zara wool coat",
      listings: sample.listings,
      scanned: sample.scanned,
    });
    equal(quote.median_gbp, 43);
    equal(quote.count, 50);
    equal(quote.low_gbp, 43);
    equal(quote.high_gbp, 43);
    equal(quote.active_asking_median_gbp, 51);
    equal(quote.active_asking_low_gbp, 51);
    equal(quote.active_asking_high_gbp, 51);
    equal(quote.estimated_sold, true);
    equal(quote.asking_to_sold_rate, 0.85);
    ok(quote.note.includes("pre-owned adult"));
    ok(quote.note.includes("Estimated sold price £43 from 50 pre-owned adult eBay listings"));
    ok(quote.note.includes("About 15% below live eBay UK pre-owned asking prices"));
    ok(quote.note.includes("asking median £51, middle half £51–£51"));
    ok(quote.note.includes("Not eBay sold history."));
    ok(quote.note.includes("Brand-new (BNWT) listings were left out."));
    ok(quote.note.includes("Kids', baby, teen, and youth listings were left out."));
    ok(!quote.note.includes("EBAY_ALLOW_PRODUCTION"));
  });

  test("does not fetch a second page once 50 qualifying listings are in hand", async () => {
    let calls = 0;
    const sample = await collectCharitySample("Next knit jumper", () => {
      calls += 1;
      return Promise.resolve({
        total: 200,
        items: Array.from({ length: 50 }, () => listing("Next knit jumper womens M", 8)),
        seen: 50,
      });
    });
    equal(calls, 1);
    equal(sample.listings.length, 50);
    equal(sample.pages, 1);
  });
});

describe("kids and BNWT filters", () => {
  const droppedKids = [
    "Next Kids Christmas Knit Jumper, Black/Multicoloured, 14 Years",
    "NEXT Baby Cable Knit Wool Jumper Crew Neck Long Sleeve Grey 9-12 Months",
    "NEXT Unisex Kids Christmas Knit Jumper, Blue Reindeer, Crew Neck, 13-14Y",
    "Primark Cares Boys Skateboarding Graphic T-Shirt Red 13-14Y",
    "Primark Boys Sports Graphic Logo Crew Neck Short Sleeve T-Shirt Burgundy 13-14Y",
    "Nike Tech Fleece Hoodie Teen XL Regular",
  ];
  const keptAdult = [
    "Barbour International Duke Waxed Cotton Jacket Black Men’s L 42\" MWX0337BK91",
    "Barbour Men’s Green Wax Jacket XL Button Front Mid-Length Point Collar Logo",
    "NEXT Womens Navy Cotton Knit Pullover Jumper Crew Neck Long Sleeve Size 18",
    "NEXT Grey Sheep Novelty Chunky Knit Crew Neck Pullover Jumper Size 8",
    "Next Men's Black V-Neck Knit Pullover Jumper Long Sleeve Size M Regular",
    "Primark Men's Black Relaxed Fit T-Shirt – Size M – 100% Cotton",
    "New Look Black Wool Coat Size 12",
    "New Balance 574 trainers size 9",
  ];
  const droppedNew = [
    "🇬🇧 Barbour International Original Waxed Men’s Jacket BRAND NEW & UNWORN🇬🇧",
    "Barbour Corbridge Wax Jacket Olive Men's XL BNWT MWX0340OL71 RRP £319",
    "ZARA NEW BURGUNDY OVERSIZED COAT WITH WOOL SIZE XS",
    "NEW ZARA AW24 ZW COLLECTION WOOL BLEND BLACK COAT 9231/745 SIZE L",
    "Zara Medium Size Manteco Wool Blend Beige Coat New With Tags",
    "Zara Grey Wool Blend Coat Brand New With Tags Size XS Slightly Oversised",
    "ZARA Manteco Cream Long Wool Lined coat Open Front Belt Pockets Size small New",
    "Next Label 100%Cotton Colour Block Knit Jumper Pink Red Orange Oversized XS BNWT",
    "NEXT Mens Plum Purple Crew Neck Knitted Jumper Size M Regular Fit New With Tags",
    "BNWT Next Red Open Knit Half Zip Collared Jumper XL RRP £41",
    "Navy Blue Star Wars x Primark T-Shirt BNWT Size S All Sizes Available",
    "New with tags Primark Black Relaxed Fit cotton T-Shirt Size XS",
    "Polo Ralph Lauren Men’s White Oxford Shirt Slim Fit Large 100% Cotton BNWT",
  ];

  test("drops kids, baby, and youth titles on an adult clothing search", () => {
    for (const title of droppedKids) ok(isKidsListing(title), title);
    for (const title of keptAdult) ok(!isKidsListing(title), title);
    const kept = selectCharityListings(
      [...droppedKids.map((title) => listing(title, 15)), ...keptAdult.map((title) => listing(title, 30))],
      "Next knit jumper",
    );
    deepEqual(kept.map((item) => item.title), keptAdult);
  });

  test("drops BNWT and brand-new titles unless the query asks for them", () => {
    for (const title of droppedNew) ok(isBrandNewListing(title), title);
    ok(!isBrandNewListing("Barbour wax jacket as new"));
    ok(!isBrandNewListing("New Look Black Wool Coat Size 12"));
    ok(!isBrandNewListing("New Balance 574 trainers size 9"));
    ok(isBrandNewListing("Barbour wax jacket", "New with tags"));
    ok(!isBrandNewListing("Barbour wax jacket", "Pre-owned"));
    const used = selectCharityListings(
      droppedNew.map((title) => listing(title, 90, "Pre-owned")),
      "Barbour wax jacket",
    );
    equal(used.length, 0);
    const wanted = selectCharityListings(
      [
        listing("Barbour wax jacket worn", 80, "Pre-owned"),
        listing("Barbour wax jacket BNWT", 200, "New"),
      ],
      "BNWT Barbour jacket",
    );
    deepEqual(wanted.map((item) => item.title), ["Barbour wax jacket BNWT"]);
  });

  test("a kids query keeps kids' listings and still drops brand new", () => {
    const kept = selectCharityListings(
      [
        listing("Next Kids Christmas Knit Jumper 14 Years", 8),
        listing("Next Kids Jumper BNWT", 25, "New"),
        listing("Next womens knit jumper", 12),
      ],
      "kids jumper",
    );
    deepEqual(kept.map((item) => item.title), [
      "Next Kids Christmas Knit Jumper 14 Years",
      "Next womens knit jumper",
    ]);
  });

  test("ignores non-GBP rows and for-parts listings", () => {
    deepEqual(parseBrowseListing({ title: "Zara coat", price: { value: "40.5", currency: "GBP" }, condition: "Pre-owned" }), {
      title: "Zara coat",
      price: 40.5,
      condition: "Pre-owned",
    });
    equal(parseBrowseListing({ title: "Zara coat", price: { value: "40", currency: "USD" } }), null);
    equal(parseBrowseListing({ title: "", price: { value: "40", currency: "GBP" } }), null);
    const kept = selectCharityListings(
      [listing("Zara wool coat for parts", 5, "For parts or not working")],
      "Zara wool coat",
    );
    equal(kept.length, 0);
  });

  test("drops teen, bundle, damaged, and accessory listings from an adult clothing search", () => {
    const dropped = [
      "Nike Tech Fleece Hoodie Teen XL",
      "Primark 3 pack t-shirt bundle",
      "Primark pyjama set",
      "Nike Tech Fleece tracksuit",
      "Next t-shirt job lot",
      "Levis 501 jeans ripped and stained",
      "Levis 501 jeans for parts",
      "Barbour wax jacket as is",
      "Barbour Thornproof Dressing wax",
      "Dr Martens spare laces",
      "Barbour hood only",
    ];
    for (const title of dropped) {
      const kept = selectCharityListings([listing(title, 15, "Pre-owned")], title.includes("Dr Martens") ? "Dr Martens boots" : title.includes("Levis") ? "Levis 501 jeans" : title.includes("Barbour") ? "Barbour wax jacket" : title.includes("Nike") ? "Nike Tech Fleece hoodie" : "Primark t-shirt");
      equal(kept.length, 0, title);
    }
    const keptWearable = selectCharityListings(
      [
        listing("Nike Tech Fleece Hoodie Black Mens L", 40),
        listing("Primark mens t-shirt size L", 4),
        listing("Levis 501 jeans W32 L32", 22),
        listing("Barbour wax jacket size L", 120),
        listing("Dr Martens 1460 boots UK 9", 70),
      ],
      "Nike Tech Fleece hoodie",
    );
    equal(keptWearable.map((item) => item.title).includes("Nike Tech Fleece Hoodie Black Mens L"), true);
    const asked = selectCharityListings(
      [listing("Next pyjama set age 8", 8), listing("Next pyjama set BNWT", 20, "New")],
      "pyjama set",
    );
    deepEqual(asked.map((item) => item.title), ["Next pyjama set age 8"]);
  });

  test("treats a singular dress search as adult clothing and keeps set-in sleeves", () => {
    ok(queryIsAdultClothing("Whistles midi dress"));
    ok(queryIsAdultClothing("Whistles midi dresses"));
    ok(!isBundleListing("Whistles midi dress with set-in sleeve"));
    ok(isBundleListing("Whistles matching set"));
    ok(isBundleListing("Next pyjama set"));
    ok(isBundleListing("Nike 2-piece set"));
    ok(isBundleListing("Cotton tracksuit set"));
    const kept = selectCharityListings(
      [
        listing("Whistles midi dress with set-in sleeve", 28),
        listing("Whistles kids dress age 6", 8),
        listing("Whistles matching set", 40),
        listing("Whistles dress BNWT", 60, "New"),
      ],
      "Whistles midi dress",
    );
    deepEqual(kept.map((item) => item.title), ["Whistles midi dress with set-in sleeve"]);
  });
});

describe("median and range", () => {
  test("trims a distant outlier and labels the central range", () => {
    const summary = summariseAskingPrices([10, 11, 12, 12, 13, 14, 15, 16, 18, 400]);
    equal(summary.outliersRemoved, 1);
    ok(!summary.prices.includes(400));
    equal(summary.medianGbp, 13);
    equal(summary.lowGbp, 12);
    equal(summary.highGbp, 15);
    equal(summary.count, 9);
    ok(summary.lowGbp != null && summary.lowGbp > 10);
    ok(summary.highGbp != null && summary.highGbp < 18);
  });

  test("drops a spike when the rest of the sample is the same price", () => {
    const summary = summariseAskingPrices([8, 8, 8, 8, 8, 80]);
    equal(summary.prices.every((price) => price === 8), true);
    equal(summary.medianGbp, 8);
    equal(summary.outliersRemoved, 1);
  });

  test("leaves a tight charity-shop sample unchanged", () => {
    const summary = summariseAskingPrices([2, 3, 3, 4, 4, 4, 5, 5, 6]);
    equal(summary.outliersRemoved, 0);
    equal(summary.count, 9);
    equal(summary.medianGbp, 4);
    equal(summary.lowGbp, 3);
    equal(summary.highGbp, 5);
  });

  test("uses the first 50 prices when more qualifying listings are supplied", () => {
    const listings = Array.from({ length: 60 }, (_, index) => listing("Primark t-shirt mens", 10 + index));
    const selected = selectCharityListings(listings, "Primark t-shirt");
    equal(selected.length, 50);
    const quote = quoteCharityBrowse({
      mode: "sandbox",
      query: "Primark t-shirt",
      listings: selected,
      scanned: 60,
    });
    equal(quote.count, 50);
    equal(quote.active_asking_median_gbp, 35);
    equal(quote.active_asking_low_gbp, 22);
    equal(quote.active_asking_high_gbp, 47);
    equal(quote.median_gbp, 30);
    equal(quote.low_gbp, 19);
    equal(quote.high_gbp, 40);
    ok(quote.note.includes("Estimated sold price £30 from 50 pre-owned adult eBay listings, middle half £19–£40"));
    ok(quote.note.includes("asking median £35, middle half £22–£47"));
    ok(quote.note.includes("Not eBay sold history."));
    ok(quote.note.includes("Live Browse stays off unless EBAY_ENV=production and EBAY_ALLOW_PRODUCTION=true."));
  });

  test("turns asking prices into an estimated sold price about 15% lower", () => {
    equal(estimatedSoldGbp(100), 85);
    equal(estimatedSoldGbp(51), 43);
    equal(estimatedSoldGbp(8), 7);
    equal(estimatedSoldGbp(1), 1);
    const quote = quoteCharityBrowse({
      mode: "production",
      query: "Zara wool coat",
      listings: [listing("Zara wool coat", 20), listing("Zara wool coat", 40), listing("Zara wool coat", 60), listing("Zara wool coat", 80)],
      scanned: 4,
    });
    equal(quote.active_asking_median_gbp, 50);
    equal(quote.median_gbp, 43);
    equal(quote.estimated_sold, true);
    ok(quote.note.includes("Estimated sold price"));
    ok(quote.note.includes("About 15% below live eBay UK pre-owned asking prices"));
    ok(quote.note.includes("Not eBay sold history."));
    ok(quote.low_gbp != null && quote.high_gbp != null && quote.median_gbp != null && quote.low_gbp <= quote.median_gbp && quote.median_gbp <= quote.high_gbp);
  });

  test("reports the middle half of a wide pre-owned sample, not the outer prices", () => {
    const prices = [80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180, 190];
    const summary = summariseAskingPrices(prices);
    equal(summary.outliersRemoved, 0);
    equal(summary.count, prices.length);
    equal(summary.medianGbp, 135);
    equal(summary.lowGbp, 108);
    equal(summary.highGbp, 163);
    ok(summary.lowGbp != null && summary.lowGbp > (prices[0] ?? 0));
    ok(summary.highGbp != null && summary.highGbp < (prices[prices.length - 1] ?? 0));
  });

  test("says when a kids or brand-new query changed the filter", () => {
    const kids = quoteCharityBrowse({
      mode: "production",
      query: "kids jumper",
      listings: [listing("Next Kids jumper 9-12 months", 6)],
      scanned: 10,
    });
    ok(kids.note.includes("pre-owned kids'"));
    ok(kids.note.includes("Estimated sold price £5"));
    ok(kids.note.includes("Not eBay sold history."));
    equal(kids.median_gbp, 5);
    equal(kids.active_asking_median_gbp, 6);
    ok(!kids.note.includes("youth listings were left out"));
    const fresh = quoteCharityBrowse({
      mode: "production",
      query: "brand new Barbour jacket",
      listings: [listing("Barbour jacket BNWT", 180, "New")],
      scanned: 10,
    });
    ok(fresh.note.includes("brand-new adult"));
    ok(!fresh.note.includes("brand-new (BNWT) listings were left out"));
    ok(!fresh.note.includes("15% below"));
    equal(fresh.estimated_sold, false);
    equal(fresh.median_gbp, 180);
    equal(fresh.active_asking_median_gbp, 180);
    const none = quoteCharityBrowse({
      mode: "production",
      query: "Zara wool coat",
      listings: [],
      scanned: 40,
    });
    equal(none.median_gbp, null);
    equal(none.count, 0);
    ok(none.note.startsWith("No pre-owned adult"));
  });
});
