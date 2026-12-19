import { describe, test } from "node:test";
import { equal, ok } from "node:assert/strict";
import {
  fetchEbayActiveListingsForWhitelist,
  fetchWithBackoff,
  marketplaceInsightsEnabled,
  parseBrowseItemSummary,
  parseBrowseSearchResponse,
  parseInsightsSale,
  parseInsightsSearchResponse,
  resetEbayWhitelistFetchState,
} from "../supabase/functions/_shared/ebayWhitelistFetch.ts";
import { itemTypeFromTitle } from "../supabase/functions/_shared/itemTypeFromTitle.ts";
import {
  aggregateMarginnSold,
  soldPointsFromListingRows,
  soldPointsFromScanRows,
} from "../supabase/functions/_shared/marginnSoldWhitelist.ts";
import {
  pickPreferredWhitelistRow,
  whitelistLookupFromRows,
} from "../supabase/functions/_shared/itemWhitelistRead.ts";
import { matchWhitelistBrand } from "../supabase/functions/_shared/whitelistBrands.ts";

describe("eBay Browse and Insights parsing", () => {
  test("keeps a GBP Browse summary and drops a USD listing", () => {
    const gbp = parseBrowseItemSummary({
      itemId: "v1|111|0",
      title: "Nike hoodie black",
      price: { value: "42.50", currency: "GBP" },
      itemWebUrl: "https://www.ebay.co.uk/itm/111",
      image: { imageUrl: "https://i.ebayimg.com/hoodie.jpg" },
      condition: "Pre-owned",
      categories: [{ categoryName: "Hoodies" }],
    });
    equal(gbp?.listing_id, "v1|111|0");
    equal(gbp?.price, 42.5);
    equal(gbp?.listing_title, "Nike hoodie black");
    equal(gbp?.condition, "Pre-owned");

    equal(
      parseBrowseItemSummary({
        itemId: "v1|222|0",
        title: "Nike hoodie",
        price: { value: "40.00", currency: "USD" },
      }),
      null,
    );
  });

  test("parseBrowseSearchResponse dedupes item ids", () => {
    const listings = parseBrowseSearchResponse({
      itemSummaries: [
        { itemId: "a", title: "Adidas trainers", price: { value: "30", currency: "GBP" } },
        { itemId: "a", title: "Adidas trainers again", price: { value: "31", currency: "GBP" } },
        { itemId: "b", title: "Adidas jeans", price: { value: "22.1", currency: "GBP" } },
      ],
    });
    equal(listings.length, 2);
    equal(listings[0]?.price, 30);
    equal(listings[1]?.price, 22.1);
  });

  test("Insights sales use lastSoldPrice and lastSoldDate", () => {
    const sale = parseInsightsSale({
      itemId: "v1|333|0",
      title: "Levi's 501 jeans",
      lastSoldPrice: { value: "28.00", currency: "GBP" },
      lastSoldDate: "2026-12-01T12:00:00.000Z",
    });
    equal(sale?.price, 28);
    equal(sale?.date_sold, "2026-12-01T12:00:00.000Z");

    const many = parseInsightsSearchResponse({
      itemSales: [
        {
          itemId: "s1",
          title: "Barbour jacket",
          lastSoldPrice: { value: "80", currency: "GBP" },
        },
      ],
    });
    equal(many.length, 1);
  });

  test("Marketplace Insights stays off unless the env flag is set", () => {
    equal(marketplaceInsightsEnabled({ get: () => undefined }), false);
    equal(marketplaceInsightsEnabled({ get: (name) => name === "EBAY_MARKETPLACE_INSIGHTS_ENABLED" ? "true" : undefined }), true);
  });
});

describe("eBay rate-limit backoff", () => {
  test("retries a 429 and then returns the successful body", async () => {
    resetEbayWhitelistFetchState();
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      if (calls === 1) {
        return new Response("slow down", { status: 429, headers: { "Retry-After": "0" } });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;
    const sleeps: number[] = [];
    const res = await fetchWithBackoff("https://api.ebay.com/buy/browse/v1/item_summary/search", {}, {
      fetchImpl,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      now: () => 1_000,
    });
    equal(res.status, 200);
    equal(calls, 2);
    ok(sleeps.length >= 1);
  });

  test("Browse fetch sends EBAY_GB and parses summaries", async () => {
    resetEbayWhitelistFetchState();
    const urls: string[] = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      urls.push(url);
      if (url.includes("/identity/v1/oauth2/token")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 7200 }), { status: 200 });
      }
      equal(new Headers(init?.headers).get("X-EBAY-C-MARKETPLACE-ID"), "EBAY_GB");
      return new Response(JSON.stringify({
        itemSummaries: [
          { itemId: "n1", title: "Nike trainers", price: { value: "55", currency: "GBP" } },
        ],
      }), { status: 200 });
    }) as typeof fetch;

    const listings = await fetchEbayActiveListingsForWhitelist("Nike trainers", {
      fetchImpl,
      env: {
        get: (name) => {
          if (name === "EBAY_CLIENT_ID") return "id";
          if (name === "EBAY_CLIENT_SECRET") return "secret";
          if (name === "EBAY_ENV") return "production";
          return undefined;
        },
      },
      sleep: async () => {},
      now: () => Date.now(),
    });
    equal(listings.length, 1);
    equal(listings[0]?.price, 55);
    ok(urls.some((u) => u.includes("/buy/browse/v1/item_summary/search")));
    ok(urls.some((u) => u.includes("q=Nike")));
  });
});

describe("item type and Marginn sold grouping", () => {
  test("itemTypeFromTitle maps common fashion titles", () => {
    equal(itemTypeFromTitle("Nike Air Max trainers UK 9"), "trainers");
    equal(itemTypeFromTitle("Stone Island hoodie"), "hoodie");
    equal(itemTypeFromTitle("mystery bundle"), "unknown");
  });

  test("scan and listing sold rows match whitelist brands", () => {
    equal(matchWhitelistBrand("nike"), "Nike");
    equal(matchWhitelistBrand("Vintage Ralph Lauren polo"), "Ralph Lauren");

    const scans = soldPointsFromScanRows([
      { brand_name: "Nike", sold_price_gbp: 40, item_type_bucket: "MED" },
      { brand_name: "Unknown", sold_price_gbp: 12, item_type_bucket: "MED" },
    ]);
    equal(scans.length, 1);
    equal(scans[0]?.brand, "Nike");
    equal(scans[0]?.item_type, "unknown");

    const listings = soldPointsFromListingRows([
      { brand: "Adidas", title: "Adidas Samba trainers", category: "Shoes", price_gbp: 35 },
    ], "price_gbp");
    equal(listings[0]?.item_type, "trainers");

    const rows = aggregateMarginnSold([
      { brand: "Nike", item_type: "hoodie", price: 20 },
      { brand: "Nike", item_type: "hoodie", price: 30 },
      { brand: "Nike", item_type: "hoodie", price: 40 },
    ]);
    equal(rows.length, 1);
    equal(rows[0]?.source, "marginn");
    equal(rows[0]?.stats.median, 30);
    equal(rows[0]?.stats.count, 3);
  });
});

describe("item_whitelist reader", () => {
  test("reads aggregate rows and prefers Marginn sold over eBay asking", () => {
    const lookup = whitelistLookupFromRows([
      {
        brand: "Nike",
        item_type: "hoodie",
        source: "ebay",
        sample_size: 20,
        median_price: 45,
        p25: 30,
        p75: 60,
        trimmed_mean: 44,
      },
      {
        brand: "Nike",
        item_type: "hoodie",
        source: "marginn",
        sample_size: 6,
        median_price: 38,
        p25: 32,
        p75: 41,
        trimmed_mean: 37.5,
      },
    ], "Nike", "hoodie");
    equal(lookup.rows.length, 2);
    equal(lookup.preferred?.source, "marginn");
    equal(lookup.preferred?.median_price, 38);
  });

  test("folds leftover listing-level rows into stats", () => {
    const lookup = whitelistLookupFromRows([
      { brand: "Adidas", item_type: "jeans", platform: "ebay", price: 20 },
      { brand: "Adidas", item_type: "jeans", platform: "ebay", price: 30 },
      { brand: "Adidas", item_type: "jeans", platform: "ebay", price: 40 },
    ], "Adidas", "jeans");
    equal(lookup.preferred?.median_price, 30);
    equal(lookup.preferred?.sample_size, 3);
    equal(pickPreferredWhitelistRow(lookup.rows)?.source, "ebay");
  });
});
