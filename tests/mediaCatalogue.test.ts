import { describe, test } from "node:test";
import { equal, ok } from "node:assert/strict";
import { cleanSellerTitle, lookupCatalogue, parseBarcode } from "../supabase/functions/_shared/mediaCatalogue.ts";
import type { EbayGtinHit } from "../supabase/functions/_shared/ebayGtinLookup.ts";
import { mockFetch } from "./mockFetch.ts";

const DUMMY = "1234567890128";
const RUMOURS = "0075992731324";
const ZELDA = "0045496420055";
const DVD = "5030917285257";

function parsed(code: string) {
  const result = parseBarcode(code);
  if (!result.ok) throw new Error(result.error);
  return result;
}

function musicRelease(args: {
  id: string;
  title: string;
  barcode?: string | null;
  artist?: string;
}) {
  return {
    id: args.id,
    title: args.title,
    barcode: args.barcode ?? null,
    "artist-credit": [{ name: args.artist ?? "" }],
  };
}

describe("lookup-media strict MusicBrainz barcodes", () => {
  test("placeholder 1234567890128 stays unknown even when the catalogue barcode matches", async () => {
    let calls = 0;
    const record = await lookupCatalogue(parsed(DUMMY), {
      fetchImpl: () => {
        calls += 1;
        return Promise.resolve(new Response(JSON.stringify({
          releases: [
            musicRelease({
              id: "ff7c5be9-bb52-41dd-a19a-e9d9b9fc30c5",
              title: "Hidden Chambers, Volume 2",
              barcode: DUMMY,
              artist: "Wu‐Tang Clan",
            }),
          ],
        }), { status: 200, headers: { "Content-Type": "application/json" } }));
      },
      ebayGtin: () => {
        calls += 1;
        return Promise.resolve({ ...zeldaHit(), matchedGtin: DUMMY, productTitle: "Hidden Chambers, Volume 2" });
      },
    });
    equal(calls, 0);
    equal(record.source, "barcode-only");
    equal(record.format, "unknown");
    equal(record.category, "other");
    equal(record.title, `Barcode ${DUMMY}`);
    ok(record.sourceNote.includes("placeholder"));
    ok(!record.title.includes("Wu"));
  });

  test("rejects a search hit with no barcode when the release detail barcode differs", async () => {
    const { fetchImpl } = mockFetch([
      {
        test: (url) => url.includes("musicbrainz.org/ws/2/release/?"),
        body: {
          releases: [musicRelease({ id: "release-1", title: "Hidden Chambers, Volume 2", barcode: null, artist: "Wu‐Tang Clan" })],
        },
      },
      {
        test: (url) => url.includes("/ws/2/release/release-1"),
        body: {
          id: "release-1",
          title: "Hidden Chambers, Volume 2",
          barcode: "093624933129",
          media: [{ format: "CD" }],
        },
      },
    ]);
    const record = await lookupCatalogue(parsed(DVD), { fetchImpl });
    equal(record.source, "barcode-only");
    equal(record.format, "unknown");
  });

  test("accepts a MusicBrainz release whose barcode is the UPC-12 form of the EAN-13", async () => {
    const { fetchImpl, calls } = mockFetch([
      {
        test: (url) => url.includes("musicbrainz.org/ws/2/release/?"),
        body: {
          releases: [
            musicRelease({ id: "wrong", title: "Hidden Chambers, Volume 2", barcode: "093624933129", artist: "Wu‐Tang Clan" }),
            musicRelease({ id: "rumours", title: "Rumours", barcode: "075992731324", artist: "Fleetwood Mac" }),
          ],
        },
      },
      {
        test: (url) => url.includes("/ws/2/release/rumours"),
        body: {
          id: "rumours",
          title: "Rumours",
          barcode: "075992731324",
          date: "1977",
          media: [{ format: "CD" }],
          "artist-credit": [{ name: "Fleetwood Mac" }],
          "label-info": [{ label: { name: "Warner Bros. Records" } }],
        },
      },
      {
        test: (url) => url.includes("coverartarchive.org/release/rumours"),
        body: { images: [{ front: true, image: "https://coverartarchive.org/release/rumours/front.jpg" }] },
      },
    ]);
    const record = await lookupCatalogue(parsed(RUMOURS), { fetchImpl });
    equal(record.source, "musicbrainz");
    equal(record.title, "Rumours");
    equal(record.creator, "Fleetwood Mac");
    equal(record.format, "cd");
    equal(record.category, "cd");
    equal(record.coverUrl, "https://coverartarchive.org/release/rumours/front.jpg");
    ok(calls[0]?.url.includes("barcode"));
    ok(calls.every((call) => !call.url.includes("/ws/2/release/wrong")));
  });

  test("prefers a verified MusicBrainz CD over an eBay GTIN hit", async () => {
    const { fetchImpl } = mockFetch([
      {
        test: (url) => url.includes("musicbrainz.org/ws/2/release/?"),
        body: { releases: [musicRelease({ id: "rumours", title: "Rumours", barcode: RUMOURS, artist: "Fleetwood Mac" })] },
      },
      {
        test: (url) => url.includes("/ws/2/release/rumours"),
        body: { id: "rumours", title: "Rumours", barcode: RUMOURS, media: [{ format: "CD" }] },
      },
    ]);
    let ebayCalled = false;
    const record = await lookupCatalogue(parsed(RUMOURS), {
      fetchImpl,
      ebayGtin: () => {
        ebayCalled = true;
        return Promise.resolve(zeldaHit());
      },
    });
    equal(record.source, "musicbrainz");
    equal(record.format, "cd");
    equal(ebayCalled, true);
  });
});

describe("lookup-media GTIN fallback", () => {
  test("resolves a Nintendo Switch game from an eBay GTIN hit", async () => {
    const { fetchImpl } = mockFetch([
      { test: (url) => url.includes("musicbrainz.org"), body: { releases: [] } },
    ]);
    const record = await lookupCatalogue(parsed(ZELDA), {
      fetchImpl,
      ebayGtin: () => Promise.resolve(zeldaHit()),
    });
    equal(record.source, "ebay-browse");
    equal(record.title, "The Legend of Zelda: Breath of the Wild");
    equal(record.format, "game");
    equal(record.category, "game");
    equal(record.formatLabel, "Nintendo Switch");
    equal(record.creator, "Nintendo");
    equal(record.coverUrl, "https://i.ebayimg.com/images/g/zelda/s-l1600.jpg");
    ok(record.sourceNote.includes("not a sold price"));
  });

  test("resolves a DVD and a Blu-ray, and a general EAN with a title", async () => {
    const { fetchImpl } = mockFetch([
      { test: (url) => url.includes("musicbrainz.org"), body: { releases: [] } },
    ]);
    const dvd = await lookupCatalogue(parsed(DVD), {
      fetchImpl,
      ebayGtin: () => Promise.resolve(discHit("The Example Film", "DVD", ["DVDs & Blu-ray"])),
    });
    equal(dvd.format, "dvd");
    equal(dvd.category, "dvd");
    equal(dvd.formatLabel, "DVD");
    equal(dvd.title, "The Example Film");
    equal(dvd.source, "ebay-browse");

    const bluray = await lookupCatalogue(parsed(DVD), {
      fetchImpl,
      ebayGtin: () => Promise.resolve(discHit("The Example Film", "Blu-ray", ["Blu-ray"])),
    });
    equal(bluray.format, "dvd");
    equal(bluray.formatLabel, "Blu-ray");

    const other = await lookupCatalogue(parsed(DVD), {
      fetchImpl,
      ebayGtin: () => Promise.resolve({
        ...discHit("Ceramic Bowl", "", ["Home & Garden"]),
        productTitle: "Ceramic Bowl",
        title: "Ceramic bowl listing",
      }),
    });
    equal(other.source, "ebay-browse");
    equal(other.title, "Ceramic Bowl");
    equal(other.format, "unknown");
    equal(other.category, "other");
    ok(!other.title.startsWith("Barcode"));
  });

  test("an eBay hit whose GTIN does not match the scan is unknown", async () => {
    const { fetchImpl } = mockFetch([
      { test: (url) => url.includes("musicbrainz.org"), body: { releases: [] } },
    ]);
    const record = await lookupCatalogue(parsed(ZELDA), {
      fetchImpl,
      ebayGtin: () => Promise.resolve({ ...zeldaHit(), matchedGtin: "093624933129" }),
    });
    equal(record.source, "barcode-only");
    equal(record.format, "unknown");
    equal(record.title, `Barcode ${ZELDA}`);
    ok(record.sourceNote.includes("eBay Browse GTIN"));
  });

  test("does not call the GTIN fallback for a book Open Library already resolved", async () => {
    const isbn = "9780141036144";
    const { fetchImpl } = mockFetch([
      {
        test: (url) => url.includes(`openlibrary.org/isbn/${isbn}.json`),
        body: { title: "Nineteen Eighty-Four", publishers: ["Penguin Books"], publish_date: "2008", physical_format: "Paperback" },
      },
      {
        test: (url) => url.includes("openlibrary.org/api/books"),
        body: { [`ISBN:${isbn}`]: { title: "Nineteen Eighty-Four", authors: [{ name: "George Orwell" }] } },
      },
    ]);
    let ebayCalled = false;
    const record = await lookupCatalogue(parsed(isbn), {
      fetchImpl,
      ebayGtin: () => {
        ebayCalled = true;
        return Promise.resolve(zeldaHit());
      },
    });
    equal(record.source, "open-library");
    equal(record.format, "book");
    equal(record.title, "Nineteen Eighty-Four");
    equal(ebayCalled, false);
  });

  test("cleans seller noise from a raw eBay title and leaves a catalogue title alone", async () => {
    equal(
      cleanSellerTitle("The Bourne Identity DVD Matt Damon. Cert 12. 2007 NEW & SEALED"),
      "The Bourne Identity DVD Matt Damon. Cert 12. 2007",
    );
    equal(
      cleanSellerTitle("Zelda Breath of the Wild CARTRIDGE ONLY FULLY WORKING FAST FREE POST VG+"),
      "Zelda Breath of the Wild",
    );
    equal(cleanSellerTitle("Rumours PRE-OWNED VERY GOOD CONDITION"), "Rumours");
    const noisy = "The Bourne Identity DVD Matt Damon. Cert 12. 2007 NEW & SEALED";
    const { fetchImpl } = mockFetch([
      { test: (url) => url.includes("musicbrainz.org"), body: { releases: [] } },
    ]);
    const cleaned = await lookupCatalogue(parsed(DVD), {
      fetchImpl,
      ebayGtin: () => Promise.resolve({
        ...discHit(noisy, "DVD", ["DVDs & Blu-ray"]),
        productTitle: "",
        title: noisy,
      }),
    });
    equal(cleaned.title, "The Bourne Identity DVD Matt Damon. Cert 12. 2007");
    equal(cleaned.format, "dvd");
    const catalogue = await lookupCatalogue(parsed(DVD), {
      fetchImpl,
      ebayGtin: () => Promise.resolve({
        ...discHit("The Bourne Identity", "DVD", ["DVDs & Blu-ray"]),
        title: noisy,
      }),
    });
    equal(catalogue.title, "The Bourne Identity");
  });
});

function zeldaHit(): EbayGtinHit {
  return {
    title: "The Legend of Zelda Breath of the Wild Nintendo Switch",
    productTitle: "The Legend of Zelda: Breath of the Wild",
    creator: "Nintendo",
    publisher: "Nintendo",
    year: "2017",
    categoryNames: ["Video Games & Consoles", "Video Games"],
    aspects: [
      { name: "Platform", value: "Nintendo Switch" },
      { name: "Publisher", value: "Nintendo" },
    ],
    imageUrl: "https://i.ebayimg.com/images/g/zelda/s-l1600.jpg",
    matchedGtin: ZELDA,
  };
}

function discHit(title: string, format: string, categories: string[]): EbayGtinHit {
  return {
    title,
    productTitle: title,
    creator: "Example Studio",
    publisher: "Example Studio",
    year: "2004",
    categoryNames: categories,
    aspects: format ? [{ name: "Format", value: format }] : [],
    imageUrl: "https://i.ebayimg.com/images/g/disc/s-l500.jpg",
    matchedGtin: DVD,
  };
}
