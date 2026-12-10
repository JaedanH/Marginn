/**
 * Public catalogue lookup for shop-floor barcodes.
 * Open Library, Google Books, MusicBrainz, and Cover Art Archive only.
 * No page scraping. The edge function sends MARGINN_CATALOGUE_USER_AGENT;
 * the browser cannot set User-Agent, so it calls this without one.
 */

export const MARGINN_CATALOGUE_USER_AGENT = "Marginn/1.0 ( https://marginn.co.uk )";

export type BarcodeKind = "isbn-10" | "isbn-13" | "ean-13" | "upc-a";
export type MediaFormat = "book" | "vinyl" | "cd" | "dvd" | "game" | "unknown";
export type MediaBinding = "hardback" | "paperback" | null;
export type CatalogueSource = "open-library" | "google-books" | "musicbrainz" | "barcode-only";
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
  options?: { userAgent?: string },
): Promise<MediaRecord> {
  const headers = acceptHeaders(options?.userAgent);
  if (parsed.isbn13) {
    const book = await lookupBook(parsed, headers);
    if (book) return book;
  }
  const music = await lookupMusic(parsed, headers);
  if (music) return music;
  return barcodeOnly(parsed);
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

async function fetchJson(url: string, headers: Record<string, string>): Promise<{ ok: true; body: unknown } | { ok: false; status: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, { headers, signal: controller.signal });
    if (!response.ok) return { ok: false, status: response.status };
    return { ok: true, body: await response.json() };
  } catch {
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonSoft(url: string, headers: Record<string, string>, retry: boolean): Promise<unknown | null> {
  const first = await fetchJson(url, headers);
  if (first.ok) return first.body;
  if (!retry || (first.status !== 0 && first.status < 500)) return null;
  await delay(1100);
  const second = await fetchJson(url, headers);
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
): Promise<MediaRecord | null> {
  const isbn13 = parsed.isbn13;
  if (!isbn13) return null;
  const [editionRaw, booksRaw] = await Promise.all([
    fetchJsonSoft(`https://openlibrary.org/isbn/${isbn13}.json`, headers, false),
    fetchJsonSoft(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn13}&format=json&jscmd=data`, headers, false),
  ]);
  const edition = asRecord(editionRaw);
  const booksRoot = asRecord(booksRaw);
  const books = booksRoot ? asRecord(booksRoot[`ISBN:${isbn13}`]) : null;
  const title = stringField(edition, "title") || stringField(books, "title");
  if (!title) {
    const google = await lookupGoogle(isbn13, headers);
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
  const raw = await fetchJsonSoft(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn13}`, headers, false);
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

async function lookupMusic(
  parsed: Extract<ParsedBarcode, { ok: true }>,
  headers: Record<string, string>,
): Promise<MediaRecord | null> {
  const query = encodeURIComponent(`barcode:${parsed.code}`);
  const searchRaw = await fetchJsonSoft(`https://musicbrainz.org/ws/2/release/?query=${query}&fmt=json`, headers, true);
  const search = asRecord(searchRaw);
  const releases = search?.releases;
  if (!Array.isArray(releases) || releases.length === 0) return null;
  const first = asRecord(releases[0]);
  if (!first) return null;
  const releaseId = stringField(first, "id");
  if (!releaseId) return null;
  const detailRaw = await fetchJsonSoft(
    `https://musicbrainz.org/ws/2/release/${releaseId}?inc=media+artist-credits+labels+release-groups&fmt=json`,
    headers,
    true,
  );
  const detail = asRecord(detailRaw) ?? first;
  const title = stringField(detail, "title") || stringField(first, "title");
  if (!title) return null;
  const formats = Array.isArray(detail.media)
    ? detail.media
      .map((entry) => stringField(asRecord(entry), "format"))
      .filter(Boolean)
    : [];
  const packaging = stringField(detail, "packaging") || stringField(first, "packaging");
  const detected = formatFromRelease(formats, packaging);
  const creator = creditNames(detail["artist-credit"]) || creditNames(first?.["artist-credit"]);
  const collectible = isCollectible(title, `${detected.formatLabel} ${packaging}`);
  const coverUrl = await coverArt(releaseId, headers);
  return {
    code: parsed.code,
    codeKind: parsed.kind,
    isbn13: parsed.isbn13,
    title,
    creator,
    publisher: labelName(detail["label-info"]),
    year: yearOf(detail.date ?? first?.date),
    format: detected.format,
    formatLabel: detected.formatLabel,
    binding: null,
    category: detected.format === "unknown" ? "other" : detected.format,
    coverUrl,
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

async function coverArt(releaseId: string, headers: Record<string, string>): Promise<string | null> {
  const raw = await fetchJsonSoft(`https://coverartarchive.org/release/${releaseId}`, headers, false);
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

function barcodeOnly(parsed: Extract<ParsedBarcode, { ok: true }>): MediaRecord {
  const book = parsed.kind === "isbn-10" || parsed.kind === "isbn-13";
  const formatLabel = book ? "Book" : parsed.kind === "upc-a" ? "UPC-A" : "EAN-13";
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
      : "No MusicBrainz match for this barcode. Format is not confirmed. Prices below are a UK shop-floor seed estimate, not a sold listing.",
    collectible: false,
  };
}
