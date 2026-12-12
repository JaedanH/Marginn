/**
 * Public catalogue lookup for shop-floor barcodes.
 * Open Library, Google Books, MusicBrainz, Cover Art Archive,
 * and an optional eBay Browse GTIN lookup (official API, injected by the edge function).
 * No page scraping. The edge function sends MARGINN_CATALOGUE_USER_AGENT;
 * the browser cannot set User-Agent, so it calls this without one.
 */
import { gtinSearchForms, gtinsMatch, isPlaceholderGtin } from "./gtinMatch.ts";
import type { EbayGtinHit } from "./ebayGtinLookup.ts";

export type CatalogueFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface CatalogueLookupOptions {
  userAgent?: string;
  fetchImpl?: CatalogueFetch;
  /** Official GTIN fallback for games, DVDs, and other non-book barcodes. */
  ebayGtin?: (gtin: string) => Promise<EbayGtinHit | null>;
}

export const MARGINN_CATALOGUE_USER_AGENT = "Marginn/1.0 ( https://marginn.co.uk )";

export type BarcodeKind = "isbn-10" | "isbn-13" | "ean-13" | "upc-a";
export type MediaFormat = "book" | "vinyl" | "cd" | "dvd" | "game" | "unknown";
export type MediaBinding = "hardback" | "paperback" | null;
export type CatalogueSource = "open-library" | "google-books" | "musicbrainz" | "ebay-browse" | "barcode-only";
export type MediaCategory = "book" | "vinyl" | "cd" | "dvd" | "game" | "other";

export interface SampleBarcode {
  code: string;
  title: string;
  detail: string;
}

/** Public catalogue examples so the floor can be tried without a physical item. */
export const SAMPLE_BARCODES: SampleBarcode[] = [
  {
    code: "9780141036144",
    title: "Nineteen Eighty-Four",
    detail: "Paperback · George Orwell",
  },
  {
    code: "9780747532699",
    title: "Harry Potter and the Philosopher's Stone",
    detail: "Hardback · J. K. Rowling",
  },
  {
    code: "602498543740",
    title: "Bang Bang You're Dead",
    detail: "Vinyl · Dirty Pretty Things",
  },
];

export interface MediaRecord {
  code: string;
  codeKind: BarcodeKind;
  isbn13: string | null;
  title: string;
  creator: string;
  publisher: string;
  year: string;
  format: MediaFormat;
  formatLabel: string;
  binding: MediaBinding;
  category: MediaCategory;
  coverUrl: string | null;
  source: CatalogueSource;
  sourceNote: string;
  collectible: boolean;
}

export type ParsedBarcode =
  | { ok: true; kind: BarcodeKind; code: string; isbn13: string | null }
  | { ok: false; error: string };

export function barcodeKindLabel(kind: BarcodeKind): string {
  switch (kind) {
    case "isbn-10":
      return "ISBN-10";
    case "isbn-13":
      return "ISBN-13";
    case "ean-13":
      return "EAN-13";
    case "upc-a":
      return "UPC-A";
  }
}

export function normaliseBarcode(raw: string): string {
  return raw.toUpperCase().replace(/[^0-9X]/g, "");
}

export function parseBarcode(raw: string): ParsedBarcode {
  const code = normaliseBarcode(raw);
  if (!code) return { ok: false, error: "Enter an ISBN or barcode." };
  if (/^\d{9}[\dX]$/.test(code) && isbn10Valid(code)) {
    return { ok: true, kind: "isbn-10", code, isbn13: isbn10To13(code) };
  }
  if (/^\d{13}$/.test(code) && ean13Valid(code)) {
    const isbn = code.startsWith("978") || code.startsWith("979");
    return { ok: true, kind: isbn ? "isbn-13" : "ean-13", code, isbn13: isbn ? code : null };
  }
  if (/^\d{12}$/.test(code) && upcAValid(code)) {
    return { ok: true, kind: "upc-a", code, isbn13: null };
  }
  if (code.length === 10 || code.length === 12 || code.length === 13) {
    return { ok: false, error: "That number failed the check digit. Check it and try again." };
  }
  return { ok: false, error: "Use an ISBN-10, ISBN-13, EAN-13, or UPC-A." };
}

export async function lookupCatalogue(
  parsed: Extract<ParsedBarcode, { ok: true }>,
  options?: CatalogueLookupOptions,
): Promise<MediaRecord> {
  const headers = acceptHeaders(options?.userAgent);
  const fetchImpl = options?.fetchImpl ?? fetch;
  if (isPlaceholderGtin(parsed.code)) return barcodeOnly(parsed, false, true);
  if (parsed.isbn13) {
    const book = await lookupBook(parsed, headers, fetchImpl);
    if (book) return book;
  }
  const ebayPromise = options?.ebayGtin
    ? options.ebayGtin(parsed.code).catch(() => null)
    : null;
  const music = await lookupMusic(parsed, headers, fetchImpl);
  if (music) return music;
  if (ebayPromise) {
    const hit = await ebayPromise;
    if (hit && gtinsMatch(parsed.code, hit.matchedGtin) && (hit.productTitle || hit.title)) {
      return recordFromEbayHit(parsed, hit);
    }
  }
  return barcodeOnly(parsed, ebayPromise != null);
}

function isbn10Valid(code: string): boolean {
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    const digit = code[i] === "X" ? 10 : Number(code[i]);
    sum += digit * (10 - i);
  }
  return sum % 11 === 0;
}

function ean13Valid(code: string): boolean {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(code[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10 === Number(code[12]);
}

function upcAValid(code: string): boolean {
  let sum = 0;
  for (let i = 0; i < 11; i += 1) sum += Number(code[i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(code[11]);
}

function isbn10To13(isbn10: string): string {
  const body = `978${isbn10.slice(0, 9)}`;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(body[i]) * (i % 2 === 0 ? 1 : 3);
  return `${body}${(10 - (sum % 10)) % 10}`;
}

function acceptHeaders(userAgent?: string): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (userAgent) headers["User-Agent"] = userAgent;
  return headers;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJson(
  url: string,
  headers: Record<string, string>,
  fetchImpl: CatalogueFetch,
): Promise<{ ok: true; body: unknown } | { ok: false; status: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetchImpl(url, { headers, signal: controller.signal });
    if (!response.ok) return { ok: false, status: response.status };
    return { ok: true, body: await response.json() };
  } catch {
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonSoft(
  url: string,
  headers: Record<string, string>,
  retry: boolean,
  fetchImpl: CatalogueFetch,
): Promise<unknown | null> {
  const first = await fetchJson(url, headers, fetchImpl);
  if (first.ok) return first.body;
  if (!retry || (first.status !== 0 && first.status < 500)) return null;
  await delay(1100);
  const second = await fetchJson(url, headers, fetchImpl);
  return second.ok ? second.body : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function stringField(record: Record<string, unknown> | null, key: string): string {
  const value = record?.[key];
  return typeof value === "string" ? value.trim() : "";
}

function yearOf(value: unknown): string {
  const match = String(value ?? "").match(/\d{4}/);
  return match ? match[0] : "";
}

function publisherName(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (!Array.isArray(value) || value.length === 0) return "";
  const first = value[0];
  if (typeof first === "string") return first.trim();
  const record = asRecord(first);
  return record && typeof record.name === "string" ? record.name.trim() : "";
}

function authorNames(value: unknown): string {
  if (!Array.isArray(value)) return "";
  return value
    .map((entry) => {
      if (typeof entry === "string") return entry.trim();
      const record = asRecord(entry);
      return record && typeof record.name === "string" ? record.name.trim() : "";
    })
    .filter(Boolean)
    .join(", ");
}

function bindingFrom(text: string): MediaBinding {
  const value = text.toLowerCase();
  if (/hardback|hardcover|hard cover/.test(value)) return "hardback";
  if (/paperback|softback|softcover|soft cover|mass market/.test(value)) return "paperback";
  return null;
}

function isCollectible(title: string, extra: string): boolean {
  return /\b(first edition|hand[- ]signed|signed copy|autograph|limited edition|box set|steelbook|deluxe edition|collectors edition|collector's edition|white label)\b/i
    .test(`${title} ${extra}`);
}

function httpsUrl(url: string): string {
  return url.replace(/^http:\/\//, "https://");
}

async function lookupBook(
  parsed: Extract<ParsedBarcode, { ok: true }>,
  headers: Record<string, string>,
  fetchImpl: CatalogueFetch,
): Promise<MediaRecord | null> {
  const isbn13 = parsed.isbn13;
  if (!isbn13) return null;
  const [editionRaw, booksRaw] = await Promise.all([
    fetchJsonSoft(`https://openlibrary.org/isbn/${isbn13}.json`, headers, false, fetchImpl),
    fetchJsonSoft(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn13}&format=json&jscmd=data`, headers, false, fetchImpl),
  ]);
  const edition = asRecord(editionRaw);
  const booksRoot = asRecord(booksRaw);
  const books = booksRoot ? asRecord(booksRoot[`ISBN:${isbn13}`]) : null;
  const title = stringField(edition, "title") || stringField(books, "title");
  if (!title) {
    const google = await lookupGoogle(isbn13, headers, fetchImpl);
    if (!google) return null;
    return bookRecord(parsed, google);
  }
  const binding = bindingFrom(stringField(edition, "physical_format"));
  return bookRecord(parsed, {
    title,
    creator: authorNames(books?.authors),
    publisher: publisherName(edition?.publishers) || publisherName(books?.publishers),
    year: yearOf(edition?.publish_date) || yearOf(books?.publish_date),
    binding,
    coverUrl: coverFromBooks(books) || coverFromIds(edition?.covers),
    source: "open-library",
    sourceNote: "Open Library public catalogue. Not a sold price.",
  });
}

function coverFromIds(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  const id = value.find((entry) => typeof entry === "number" && entry > 0);
  return typeof id === "number" ? `https://covers.openlibrary.org/b/id/${id}-L.jpg` : null;
}

function coverFromBooks(books: Record<string, unknown> | null): string | null {
  const cover = asRecord(books?.cover);
  const large = cover && typeof cover.large === "string" ? cover.large : "";
  const medium = cover && typeof cover.medium === "string" ? cover.medium : "";
  const url = large || medium;
  return url ? httpsUrl(url) : null;
}

async function lookupGoogle(
  isbn13: string,
  headers: Record<string, string>,
  fetchImpl: CatalogueFetch,
): Promise<{
  title: string;
  creator: string;
  publisher: string;
  year: string;
  binding: MediaBinding;
  coverUrl: string | null;
  source: "google-books";
  sourceNote: string;
} | null> {
  const raw = await fetchJsonSoft(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn13}`, headers, false, fetchImpl);
  const root = asRecord(raw);
  const items = root?.items;
  if (!Array.isArray(items) || items.length === 0) return null;
  const info = asRecord(asRecord(items[0])?.volumeInfo);
  const title = stringField(info, "title");
  if (!title) return null;
  const images = asRecord(info?.imageLinks);
  const thumb = (typeof images?.thumbnail === "string" && images.thumbnail)
    || (typeof images?.smallThumbnail === "string" && images.smallThumbnail)
    || "";
  const categories = Array.isArray(info?.categories) ? info.categories.filter((entry) => typeof entry === "string").join(" ") : "";
  return {
    title,
    creator: authorNames(info?.authors),
    publisher: stringField(info, "publisher"),
    year: yearOf(info?.publishedDate),
    binding: bindingFrom(`${stringField(info, "subtitle")} ${categories}`),
    coverUrl: thumb ? httpsUrl(thumb) : null,
    source: "google-books",
    sourceNote: "Google Books public API. Not a sold price.",
  };
}

function bookRecord(
  parsed: Extract<ParsedBarcode, { ok: true }>,
  fields: {
    title: string;
    creator: string;
    publisher: string;
    year: string;
    binding: MediaBinding;
    coverUrl: string | null;
    source: "open-library" | "google-books";
    sourceNote: string;
  },
): MediaRecord {
  const formatLabel = fields.binding === "hardback" ? "Hardback" : fields.binding === "paperback" ? "Paperback" : "Book";
  return {
    code: parsed.code,
    codeKind: parsed.kind,
    isbn13: parsed.isbn13,
    title: fields.title,
    creator: fields.creator,
    publisher: fields.publisher,
    year: fields.year,
    format: "book",
    formatLabel,
    binding: fields.binding,
    category: "book",
    coverUrl: fields.coverUrl,
    source: fields.source,
    sourceNote: fields.sourceNote,
    collectible: isCollectible(fields.title, formatLabel),
  };
}

function releaseBarcodes(record: Record<string, unknown> | null): string[] {
  if (!record) return [];
  const value = record.barcode;
  if (typeof value === "string" && value.trim()) return [value.trim()];
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
}

function barcodesMatchScanned(scanned: string, barcodes: string[]): boolean {
  if (isPlaceholderGtin(scanned)) return false;
  return barcodes.some((barcode) => gtinsMatch(scanned, barcode) && !isPlaceholderGtin(barcode));
}

async function lookupMusic(
  parsed: Extract<ParsedBarcode, { ok: true }>,
  headers: Record<string, string>,
  fetchImpl: CatalogueFetch,
): Promise<MediaRecord | null> {
  for (const form of gtinSearchForms(parsed.code)) {
    const record = await lookupMusicForm(parsed, form, headers, fetchImpl);
    if (record) return record;
  }
  return null;
}

async function lookupMusicForm(
  parsed: Extract<ParsedBarcode, { ok: true }>,
  form: string,
  headers: Record<string, string>,
  fetchImpl: CatalogueFetch,
): Promise<MediaRecord | null> {
  const query = encodeURIComponent(`barcode:${form}`);
  const searchRaw = await fetchJsonSoft(
    `https://musicbrainz.org/ws/2/release/?query=${query}&fmt=json&limit=25`,
    headers,
    true,
    fetchImpl,
  );
  const search = asRecord(searchRaw);
  const releases = search?.releases;
  if (!Array.isArray(releases) || releases.length === 0) return null;
  let detailBudget = 3;
  for (const entry of releases) {
    const release = asRecord(entry);
    if (!release) continue;
    const releaseId = stringField(release, "id");
    if (!releaseId) continue;
    const listed = releaseBarcodes(release);
    if (listed.length > 0 && !barcodesMatchScanned(parsed.code, listed)) continue;
    if (listed.length === 0 && detailBudget <= 0) continue;
    if (listed.length === 0) detailBudget -= 1;
    const detailRaw = await fetchJsonSoft(
      `https://musicbrainz.org/ws/2/release/${releaseId}?inc=media+artist-credits+labels+release-groups&fmt=json`,
      headers,
      true,
      fetchImpl,
    );
    const detail = asRecord(detailRaw);
    const detailCodes = releaseBarcodes(detail);
    if (detailCodes.length > 0 && !barcodesMatchScanned(parsed.code, detailCodes)) continue;
    if (detailCodes.length === 0 && listed.length === 0) continue;
    const source = detail ?? release;
    const record = musicRecord(parsed, source, release);
    if (!record) continue;
    record.coverUrl = await coverArt(releaseId, headers, fetchImpl);
    return record;
  }
  return null;
}

function musicRecord(
  parsed: Extract<ParsedBarcode, { ok: true }>,
  detail: Record<string, unknown>,
  searchHit: Record<string, unknown>,
): MediaRecord | null {
  const title = stringField(detail, "title") || stringField(searchHit, "title");
  if (!title) return null;
  const formats = Array.isArray(detail.media)
    ? detail.media
      .map((entry) => stringField(asRecord(entry), "format"))
      .filter(Boolean)
    : [];
  const packaging = stringField(detail, "packaging") || stringField(searchHit, "packaging");
  const detected = formatFromRelease(formats, packaging);
  const creator = creditNames(detail["artist-credit"]) || creditNames(searchHit["artist-credit"]);
  const collectible = isCollectible(title, `${detected.formatLabel} ${packaging}`);
  return {
    code: parsed.code,
    codeKind: parsed.kind,
    isbn13: parsed.isbn13,
    title,
    creator,
    publisher: labelName(detail["label-info"]) || labelName(searchHit["label-info"]),
    year: yearOf(detail.date ?? searchHit.date),
    format: detected.format,
    formatLabel: detected.formatLabel,
    binding: null,
    category: detected.format === "unknown" ? "other" : detected.format,
    coverUrl: null,
    source: "musicbrainz",
    sourceNote: "MusicBrainz public API and Cover Art Archive. Not a sold price.",
    collectible,
  };
}

function formatFromRelease(formats: string[], packaging: string): { format: MediaFormat; formatLabel: string } {
  const blob = `${formats.join(" ")} ${packaging}`.toLowerCase();
  if (/vinyl|\blp\b/.test(blob)) return { format: "vinyl", formatLabel: "Vinyl" };
  if (/blu-ray|blu ray/.test(blob)) return { format: "dvd", formatLabel: "Blu-ray" };
  if (/\bdvd\b|\bvhs\b|laserdisc/.test(blob)) return { format: "dvd", formatLabel: "DVD" };
  if (/playstation|xbox|nintendo|video game/.test(blob)) return { format: "game", formatLabel: "Video game" };
  if (/\bcd\b|sacd|cd-rom|compact disc/.test(blob) || /jewel case/.test(blob)) return { format: "cd", formatLabel: "CD" };
  if (/keep case/.test(blob)) return { format: "dvd", formatLabel: "DVD" };
  return { format: "unknown", formatLabel: packaging || "Release" };
}

function creditNames(value: unknown): string {
  if (!Array.isArray(value)) return "";
  return value
    .map((entry) => {
      const record = asRecord(entry);
      if (!record) return "";
      if (typeof record.name === "string" && record.name.trim()) return record.name.trim();
      const artist = asRecord(record.artist);
      return artist && typeof artist.name === "string" ? artist.name.trim() : "";
    })
    .filter(Boolean)
    .join(", ");
}

function labelName(value: unknown): string {
  if (!Array.isArray(value) || value.length === 0) return "";
  const label = asRecord(asRecord(value[0])?.label);
  return label && typeof label.name === "string" ? label.name.trim() : "";
}

async function coverArt(releaseId: string, headers: Record<string, string>, fetchImpl: CatalogueFetch): Promise<string | null> {
  const raw = await fetchJsonSoft(`https://coverartarchive.org/release/${releaseId}`, headers, false, fetchImpl);
  const root = asRecord(raw);
  const images = root?.images;
  if (!Array.isArray(images) || images.length === 0) return null;
  const front = images.find((image) => asRecord(image)?.front === true) ?? images[0];
  const record = asRecord(front);
  const thumbs = asRecord(record?.thumbnails);
  const url = (typeof thumbs?.large === "string" && thumbs.large)
    || (typeof thumbs?.small === "string" && thumbs.small)
    || (typeof record?.image === "string" && record.image)
    || "";
  return url ? httpsUrl(url) : null;
}

function barcodeOnly(
  parsed: Extract<ParsedBarcode, { ok: true }>,
  gtinAttempted = false,
  placeholder = false,
): MediaRecord {
  const book = parsed.kind === "isbn-10" || parsed.kind === "isbn-13";
  const formatLabel = book ? "Book" : parsed.kind === "upc-a" ? "UPC-A" : "EAN-13";
  const unknownNote = placeholder
    ? "This barcode is a placeholder, not a product code. No catalogue match was used. Prices below are a UK shop-floor seed estimate, not a sold listing."
    : gtinAttempted
    ? "No MusicBrainz or eBay Browse GTIN match for this barcode. Format is not confirmed. Prices below are a UK shop-floor seed estimate, not a sold listing."
    : "No MusicBrainz match for this barcode. Format is not confirmed. Prices below are a UK shop-floor seed estimate, not a sold listing.";
  return {
    code: parsed.code,
    codeKind: parsed.kind,
    isbn13: parsed.isbn13,
    title: book ? `ISBN ${parsed.isbn13 ?? parsed.code}` : `Barcode ${parsed.code}`,
    creator: "",
    publisher: "",
    year: "",
    format: book ? "book" : "unknown",
    formatLabel,
    binding: null,
    category: book ? "book" : "other",
    coverUrl: null,
    source: "barcode-only",
    sourceNote: book
      ? "No Open Library or Google Books match for this ISBN. Prices below are a UK shop-floor seed estimate, not a sold listing."
      : unknownNote,
    collectible: false,
  };
}

function aspectText(hit: EbayGtinHit, name: RegExp): string {
  return hit.aspects.find((aspect) => name.test(aspect.name))?.value ?? "";
}

function formatFromEbay(hit: EbayGtinHit): { format: MediaFormat; formatLabel: string; category: MediaCategory } {
  const structured = `${hit.categoryNames.join(" ")} ${hit.aspects.map((aspect) => `${aspect.name} ${aspect.value}`).join(" ")}`;
  const titles = `${hit.productTitle} ${hit.title}`;
  const formatAspect = aspectText(hit, /^(format|type|media)$/i);
  const platform = aspectText(hit, /^platform$/i);
  const specific = `${formatAspect} ${titles}`;
  const categoryBlob = hit.categoryNames.join(" ");
  const game = /\bvideo games?\b/i.test(structured)
    || /\b(nintendo|playstation|xbox|game boy|gamecube)\b/i.test(structured)
    || (/\bplatform\b/i.test(structured) && /\b(switch|playstation|xbox|nintendo|pc|ps[1-5])\b/i.test(structured))
    || /\b(nintendo switch|playstation \d|xbox (?:one|series|360))\b/i.test(titles);
  if (game) {
    return { format: "game", formatLabel: platform || "Video game", category: "game" };
  }
  const saysBluRay = /blu-ray|blu ray|4k ultra hd/i.test(specific)
    || (/blu-ray|blu ray/i.test(categoryBlob) && !/\bdvd/i.test(categoryBlob));
  if (saysBluRay) return { format: "dvd", formatLabel: "Blu-ray", category: "dvd" };
  if (/\bdvd\b/i.test(specific) || /\bdvds?\b|\bfilms?\b|\bmovies?\b/i.test(`${categoryBlob} ${specific}`)) {
    return { format: "dvd", formatLabel: "DVD", category: "dvd" };
  }
  const mediaBlob = `${structured} ${titles}`;
  if (/\bvinyl\b|\blp\b/i.test(mediaBlob)) return { format: "vinyl", formatLabel: "Vinyl", category: "vinyl" };
  if (/\bcd\b|compact disc/i.test(mediaBlob)) return { format: "cd", formatLabel: "CD", category: "cd" };
  return { format: "unknown", formatLabel: "Barcode", category: "other" };
}

const SELLER_TITLE_NOISE = [
  /\bbrand\s+new\b/gi,
  /\bnew\s*(?:&|and)\s*sealed\b/gi,
  /\bpre[-\s]?owned\b/gi,
  /\bcartridge\s+only\b/gi,
  /\bfully\s+working\b/gi,
  /\bfast\s+free\s+post(?:age)?\b/gi,
  /\bvery\s+good\s+condition\b/gi,
  /\bvg\s*\+/gi,
];

/** Strip seller condition and postage noise when the catalogue title is missing. */
export function cleanSellerTitle(title: string): string {
  let text = title;
  for (const pattern of SELLER_TITLE_NOISE) text = text.replace(pattern, " ");
  text = text
    .replace(/\s+[|•]+\s+/g, " ")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,])/g, "$1")
    .replace(/^[.\-|,\s]+|[.\-|,\s]+$/g, "")
    .trim();
  return text || title.trim();
}

function recordFromEbayHit(
  parsed: Extract<ParsedBarcode, { ok: true }>,
  hit: EbayGtinHit,
): MediaRecord {
  const detected = formatFromEbay(hit);
  const title = (hit.productTitle.trim() || cleanSellerTitle(hit.title)).trim();
  const formatLabel = detected.formatLabel === "Barcode"
    ? barcodeKindLabel(parsed.kind)
    : detected.formatLabel;
  return {
    code: parsed.code,
    codeKind: parsed.kind,
    isbn13: parsed.isbn13,
    title,
    creator: hit.creator,
    publisher: hit.publisher,
    year: hit.year,
    format: detected.format,
    formatLabel,
    binding: null,
    category: detected.category,
    coverUrl: hit.imageUrl,
    source: "ebay-browse",
    sourceNote: "eBay Browse GTIN match on EBAY_GB. Identification only, not a sold price.",
    collectible: isCollectible(title, formatLabel),
  };
}
