import { describe, test } from "node:test";
import { equal, ok } from "node:assert/strict";
import { searchEbayByGtin } from "../supabase/functions/_shared/ebayGtinLookup.ts";
import { ebayRuntimeFromEnv, fetchEbayClientToken } from "../supabase/functions/_shared/ebayAppToken.ts";
import { mockFetch } from "./mockFetch.ts";

const ZELDA = "0045496420055";
const DVD = "5030917285257";

describe("eBay Browse GTIN lookup", () => {
  test("uses item_summary/search?gtin= on EBAY_GB and keeps a product whose GTIN matches", async () => {
    const { fetchImpl, calls } = mockFetch([
      {
        test: (url) => url.includes("item_summary/search") && url.includes(`gtin=${ZELDA}`),
        body: {
          itemSummaries: [
            {
              itemId: "v1|111|0",
              title: "Zelda random seller title",
              image: { imageUrl: "http://i.ebayimg.com/images/g/zelda/s-l500.jpg" },
              categories: [{ categoryName: "Video Games" }],
              product: {
                title: "The Legend of Zelda: Breath of the Wild",
                gtins: [ZELDA],
                image: { imageUrl: "https://i.ebayimg.com/images/g/cover/s-l1600.jpg" },
                aspects: [
                  { localizedName: "Platform", localizedValues: ["Nintendo Switch"] },
                  { localizedName: "Publisher", localizedValues: ["Nintendo"] },
                  { localizedName: "Release Year", localizedValues: ["2017"] },
                ],
              },
            },
          ],
        },
      },
    ]);
    const hit = await searchEbayByGtin({
      host: "https://api.ebay.com",
      accessToken: "token",
      gtin: ZELDA,
      fetchImpl,
    });
    equal(calls.length, 1);
    ok(calls[0]?.url.includes("/buy/browse/v1/item_summary/search?"));
    ok(calls[0]?.url.includes(`gtin=${ZELDA}`));
    ok(calls[0]?.url.includes("fieldgroups=PRODUCT"));
    ok(!calls[0]?.url.includes("q="));
    equal(calls[0]?.marketplace, "EBAY_GB");
    equal(hit?.productTitle, "The Legend of Zelda: Breath of the Wild");
    equal(hit?.matchedGtin, ZELDA);
    equal(hit?.imageUrl, "https://i.ebayimg.com/images/g/cover/s-l1600.jpg");
    equal(hit?.publisher, "Nintendo");
    equal(hit?.year, "2017");
    ok(hit?.categoryNames.includes("Video Games"));
  });

  test("does not search eBay for a placeholder barcode", async () => {
    let calls = 0;
    const fetchImpl = (): Promise<Response> => {
      calls += 1;
      return Promise.resolve(new Response(JSON.stringify({
        itemSummaries: [{ title: "Hidden Chambers", product: { title: "Hidden Chambers", gtins: ["1234567890128"] } }],
      }), { status: 200 }));
    };
    const hit = await searchEbayByGtin({
      host: "https://api.ebay.com",
      accessToken: "token",
      gtin: "1234567890128",
      fetchImpl,
    });
    equal(hit, null);
    equal(calls, 0);
  });

  test("rejects a candidate whose returned GTIN does not match the scanned code", async () => {
    const { fetchImpl, calls } = mockFetch([
      {
        test: (url) => url.includes(`gtin=${ZELDA}`),
        body: {
          itemSummaries: [
            {
              title: "Hidden Chambers, Volume 2",
              product: { title: "Hidden Chambers, Volume 2", gtins: ["093624933129"] },
            },
          ],
        },
      },
    ]);
    const hit = await searchEbayByGtin({
      host: "https://api.ebay.com",
      accessToken: "token",
      gtin: ZELDA,
      fetchImpl,
    });
    equal(hit, null);
    equal(calls.length, 2);
    ok(calls[1]?.url.includes("gtin=045496420055"));
    ok(!calls.some((call) => call.url.includes("/item/")));
  });

  test("reads getItem when the summary omits the GTIN, and skips a mismatched item", async () => {
    const { fetchImpl, calls } = mockFetch([
      {
        test: (url) => url.includes("item_summary/search") && url.includes(`gtin=${DVD}`),
        body: {
          itemSummaries: [
            { itemId: "v1|wrong|0", title: "Some other disc" },
            { itemId: "v1|right|0", title: "Seller DVD title" },
          ],
        },
      },
      {
        test: (url) => url.includes("/item/v1%7Cwrong%7C0"),
        body: {
          itemId: "v1|wrong|0",
          title: "Wrong film",
          product: { gtins: ["0000000000000"], title: "Wrong film" },
        },
      },
      {
        test: (url) => url.includes("/item/v1%7Cright%7C0"),
        body: {
          itemId: "v1|right|0",
          title: "Seller copy of The Example Film DVD",
          categories: [{ categoryName: "DVDs & Blu-ray" }],
          product: {
            title: "The Example Film",
            gtins: ["05030917285257"],
            image: { imageUrl: "https://i.ebayimg.com/images/g/dvd/s-l500.jpg" },
            aspects: [{ localizedName: "Format", localizedValues: ["DVD"] }],
          },
        },
      },
    ]);
    const hit = await searchEbayByGtin({
      host: "https://api.ebay.com",
      accessToken: "token",
      gtin: DVD,
      fetchImpl,
    });
    equal(hit?.productTitle, "The Example Film");
    equal(hit?.imageUrl, "https://i.ebayimg.com/images/g/dvd/s-l500.jpg");
    ok(calls.some((call) => call.url.includes("/item/v1%7Cright%7C0")));
    ok(gtinEquivalentSeen(hit?.matchedGtin, DVD));
  });

  test("tries the UPC-12 form only when the EAN-13 search is empty", async () => {
    const { fetchImpl, calls } = mockFetch([
      {
        test: (url) => url.includes(`gtin=${ZELDA}`),
        body: { itemSummaries: [] },
      },
      {
        test: (url) => url.includes("gtin=045496420055"),
        body: {
          itemSummaries: [
            {
              title: "Zelda",
              product: { title: "The Legend of Zelda: Breath of the Wild", gtins: ["045496420055"] },
              categories: [{ categoryName: "Video Games" }],
            },
          ],
        },
      },
    ]);
    const hit = await searchEbayByGtin({
      host: "https://api.ebay.com",
      accessToken: "token",
      gtin: ZELDA,
      fetchImpl,
    });
    equal(hit?.productTitle, "The Legend of Zelda: Breath of the Wild");
    equal(calls.length, 2);
    ok(calls[0]?.url.includes(`gtin=${ZELDA}`));
    ok(calls[1]?.url.includes("gtin=045496420055"));
  });

  test("a 12-digit UPC searches the EAN-13 form first and continues when that form has no verified GTIN", async () => {
    const upc = "045496420055";
    const ean = "0045496420055";
    const { fetchImpl, calls } = mockFetch([
      {
        test: (url) => url.includes(`gtin=${ean}`),
        body: {
          itemSummaries: [
            { itemId: "v1|unverified|0", title: "Zelda listing with no catalogue GTIN" },
          ],
        },
      },
      {
        test: (url) => url.includes(`gtin=${upc}`) && !url.includes(ean),
        body: {
          itemSummaries: [
            {
              title: "Zelda seller title",
              product: {
                title: "The Legend of Zelda: Breath of the Wild",
                gtins: [upc],
              },
              categories: [{ categoryName: "Video Games" }],
            },
          ],
        },
      },
    ]);
    const hit = await searchEbayByGtin({
      host: "https://api.ebay.com",
      accessToken: "token",
      gtin: upc,
      fetchImpl,
    });
    equal(hit?.productTitle, "The Legend of Zelda: Breath of the Wild");
    equal(calls.length, 2);
    ok(calls[0]?.url.includes(`gtin=${ean}`));
    ok(calls[1]?.url.includes(`gtin=${upc}`));
    ok(!calls.some((call) => call.url.includes("/item/")));
  });
});

function gtinEquivalentSeen(matched: string | undefined, scanned: string): boolean {
  return matched === scanned || matched === `0${scanned}` || scanned === `0${matched}`;
}

describe("eBay token host", () => {
  test("stays on the sandbox until production is explicitly allowed", () => {
    equal(ebayRuntimeFromEnv({ get: () => undefined }).host, "https://api.sandbox.ebay.com");
    equal(
      ebayRuntimeFromEnv({
        get: (name) => name === "EBAY_ENV" ? "production" : undefined,
      }).mode,
      "sandbox",
    );
    equal(
      ebayRuntimeFromEnv({
        get: (name) => {
          if (name === "EBAY_ENV") return "production";
          if (name === "EBAY_ALLOW_PRODUCTION") return "true";
          return undefined;
        },
      }).host,
      "https://api.ebay.com",
    );
  });

  test("reads the client-credentials token and ignores a failed token response", async () => {
    const okFetch = mockFetch([
      { test: (url) => url.includes("/identity/v1/oauth2/token"), body: { access_token: "abc" } },
    ]);
    equal(await fetchEbayClientToken({
      host: "https://api.ebay.com",
      clientId: "id",
      clientSecret: "secret",
      fetchImpl: okFetch.fetchImpl,
    }), "abc");
    const denied = mockFetch([
      { test: () => true, status: 401, body: {} },
    ]);
    equal(await fetchEbayClientToken({
      host: "https://api.ebay.com",
      clientId: "id",
      clientSecret: "secret",
      fetchImpl: denied.fetchImpl,
    }), null);
  });
});
