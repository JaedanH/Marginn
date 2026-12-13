/**
 * eBay Browse API GTIN lookup. Official item_summary/search?gtin= plus getItem.
 * A hit is returned only when the payload's own GTIN matches the scanned code.
 */

import { gtinsMatch, gtinSearchForms, isPlaceholderGtin } from "./gtinMatch.ts";

export interface EbayAspect {
  name: string;
  value: string;
}

export interface EbayGtinHit {
  title: string;
  productTitle: string;
  creator: string;
  publisher: string;
  year: string;
  categoryNames: string[];
  aspects: EbayAspect[];
  imageUrl: string | null;
  matchedGtin: string;
}

const SEARCH_LIMIT = 5;
const DETAIL_CAP = 2;
const SEARCH_TIMEOUT_MS = 6000;
const DETAIL_TIMEOUT_MS = 3500;

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function stringField(record: Record<string, unknown> | null, key: string): string {
  const value = record?.[key];
  return typeof value === "string" ? value.trim() : "";
}

function pushGtin(found: string[], value: unknown): void {
  if (typeof value === "string" && value.trim()) found.push(value.trim());
  else if (Array.isArray(value)) {
    for (const entry of value) pushGtin(found, entry);
  }
}

function collectGtins(item: Record<string, unknown>): string[] {
  const found: string[] = [];
  pushGtin(found, item.gtin);
  pushGtin(found, item.gtins);
  const product = asRecord(item.product);
  if (product) {
    pushGtin(found, product.gtin);
    pushGtin(found, product.gtins);
  }
  return found;
}

function joinValues(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (!Array.isArray(value)) return "";
  return value
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .map((entry) => entry.trim())
    .join(", ");
}

function readAspects(item: Record<string, unknown>): EbayAspect[] {
  const out: EbayAspect[] = [];
  const push = (name: string, value: string) => {
    if (!name || !value) return;
    out.push({ name, value });
  };
  if (Array.isArray(item.localizedAspects)) {
    for (const entry of item.localizedAspects) {
      const record = asRecord(entry);
      push(
        stringField(record, "name") || stringField(record, "localizedName"),
        stringField(record, "value") || joinValues(record?.localizedValues),
      );
    }
  }
  const product = asRecord(item.product);
  if (Array.isArray(product?.aspects)) {
    for (const entry of product.aspects) {
      const record = asRecord(entry);
      push(
        stringField(record, "localizedName") || stringField(record, "name"),
        joinValues(record?.localizedValues) || stringField(record, "value"),
      );
    }
  }
  return out;
}

function aspectValue(aspects: EbayAspect[], names: string[]): string {
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  for (const aspect of aspects) {
    if (wanted.has(aspect.name.toLowerCase()) && aspect.value.trim()) return aspect.value.trim();
  }
  return "";
}

function yearOf(value: string): string {
  const match = value.match(/\d{4}/);
  return match ? match[0] : "";
}

function httpsUrl(url: string): string {
  return url.replace(/^http:\/\//, "https://");
}

function imageUrlOf(item: Record<string, unknown>): string | null {
  const product = asRecord(item.product);
  const productImage = asRecord(product?.image);
  const image = asRecord(item.image);
  const thumbs = Array.isArray(item.thumbnailImages) ? item.thumbnailImages : [];
  const thumb = asRecord(thumbs[0]);
  const url = stringField(productImage, "imageUrl")
    || stringField(image, "imageUrl")
    || stringField(thumb, "imageUrl");
  return url ? httpsUrl(url) : null;
}

function categoryNamesOf(item: Record<string, unknown>): string[] {
  const names: string[] = [];
  if (Array.isArray(item.categories)) {
    for (const entry of item.categories) {
      const name = stringField(asRecord(entry), "categoryName");
      if (name) names.push(name);
    }
  }
  const path = stringField(item, "categoryPath");
  if (path) {
    for (const part of path.split("|")) {
      const name = part.trim();
      if (name) names.push(name);
    }
  }
  return names;
}

function identifierAspectGtins(aspects: EbayAspect[]): string[] {
  return aspects
    .filter((aspect) => /^(gtin|upc|ean|isbn)$/i.test(aspect.name))
    .map((aspect) => aspect.value);
}

/** Null when this item does not carry a GTIN equal to the scanned code. */
export function hitFromEbayItem(item: unknown, scanned: string): EbayGtinHit | null {
  const record = asRecord(item);
  if (!record) return null;
  const aspects = readAspects(record);
  const gtins = [...collectGtins(record), ...identifierAspectGtins(aspects)];
  const matched = gtins.find((gtin) => gtinsMatch(scanned, gtin) && !isPlaceholderGtin(gtin));
  if (!matched || isPlaceholderGtin(scanned)) return null;
  const product = asRecord(record.product);
  const productTitle = product ? stringField(product, "title") : "";
  const title = stringField(record, "title");
  if (!productTitle && !title) return null;
  return {
    title,
    productTitle,
    creator: aspectValue(aspects, ["developer", "artist", "author", "director", "brand", "studio"]),
    publisher: aspectValue(aspects, ["publisher", "label", "studio", "brand"]),
    year: yearOf(aspectValue(aspects, ["release year", "publication year", "year"])),
    categoryNames: categoryNamesOf(record),
    aspects,
    imageUrl: imageUrlOf(record),
    matchedGtin: matched,
  };
}

async function readJson(
  fetchImpl: typeof fetch,
  url: string,
  accessToken: string,
  marketplaceId: string,
  timeoutMs: number,
): Promise<unknown | null> {
  try {
    const response = await fetchImpl(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-EBAY-C-MARKETPLACE-ID": marketplaceId,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

function itemIdOf(item: Record<string, unknown>): string {
  return stringField(item, "itemId");
}

async function searchSummaries(args: {
  host: string;
  accessToken: string;
  scanned: string;
  form: string;
  marketplaceId: string;
  fetchImpl: typeof fetch;
}): Promise<{ hit: EbayGtinHit | null; detailIds: string[]; failed: boolean }> {
  const params = new URLSearchParams({
    gtin: args.form,
    limit: String(SEARCH_LIMIT),
    fieldgroups: "PRODUCT",
  });
  const url = `${args.host}/buy/browse/v1/item_summary/search?${params}`;
  const body = await readJson(args.fetchImpl, url, args.accessToken, args.marketplaceId, SEARCH_TIMEOUT_MS);
  if (!body) return { hit: null, detailIds: [], failed: true };
  const root = asRecord(body);
  const summaries = Array.isArray(root?.itemSummaries) ? root.itemSummaries : [];
  const detailIds: string[] = [];
  for (const summary of summaries) {
    const hit = hitFromEbayItem(summary, args.scanned);
    if (hit) return { hit, detailIds: [], failed: false };
    const record = asRecord(summary);
    const id = record ? itemIdOf(record) : "";
    if (id && collectGtins(record ?? {}).length === 0 && identifierAspectGtins(readAspects(record ?? {})).length === 0) {
      detailIds.push(id);
    }
  }
  return { hit: null, detailIds, failed: false };
}

export async function searchEbayByGtin(args: {
  host: string;
  accessToken: string;
  gtin: string;
  marketplaceId?: string;
  fetchImpl?: typeof fetch;
}): Promise<EbayGtinHit | null> {
  if (!args.accessToken || isPlaceholderGtin(args.gtin)) return null;
  const fetchImpl = args.fetchImpl ?? fetch;
  const marketplaceId = args.marketplaceId ?? "EBAY_GB";
  const forms = gtinSearchForms(args.gtin);
  const detailIds: string[] = [];
  for (const form of forms) {
    const outcome = await searchSummaries({
      host: args.host,
      accessToken: args.accessToken,
      scanned: args.gtin,
      form,
      marketplaceId,
      fetchImpl,
    });
    if (outcome.hit) return outcome.hit;
    if (outcome.failed) continue;
    for (const id of outcome.detailIds) {
      if (!detailIds.includes(id)) detailIds.push(id);
    }
  }
  // Item details are the slow path. Try every GTIN form's summaries first so a
  // 12-digit UPC does not wait on getItem before the 13-digit EAN search.
  for (const itemId of detailIds.slice(0, DETAIL_CAP)) {
    const detailUrl = `${args.host}/buy/browse/v1/item/${encodeURIComponent(itemId)}?fieldgroups=PRODUCT`;
    const detail = await readJson(fetchImpl, detailUrl, args.accessToken, marketplaceId, DETAIL_TIMEOUT_MS);
    const hit = hitFromEbayItem(detail, args.gtin);
    if (hit) return hit;
  }
  return null;
}
