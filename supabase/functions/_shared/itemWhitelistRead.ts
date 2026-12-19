/**
 * Read item_whitelist aggregates (new shape) and, if needed, fold leftover
 * listing-level rows so analyse-item / score-comparables keep working.
 */
import { computePriceStats, type PriceStats } from "./whitelistStats.ts";

export type WhitelistSource = "ebay" | "ebay_sold" | "marginn";

export type WhitelistStatRow = {
  brand: string;
  item_type: string;
  source: string;
  sample_size: number;
  median_price: number;
  p25: number | null;
  p75: number | null;
  trimmed_mean: number | null;
  updated_at: string | null;
};

export type WhitelistLookup = {
  brand: string;
  item_type: string;
  rows: WhitelistStatRow[];
  preferred: WhitelistStatRow | null;
};

type QueryResult = { data: unknown; error: { message: string } | null };

export type WhitelistReadClient = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: string) => any;
};

const SELECT_COLS =
  "brand, item_type, source, platform, sample_size, median_price, p25, p75, trimmed_mean, price, updated_at, date_scraped";

function asRows(data: unknown): Record<string, unknown>[] {
  if (!Array.isArray(data)) return [];
  return data.filter((row): row is Record<string, unknown> => !!row && typeof row === "object");
}

function num(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function sourceOf(row: Record<string, unknown>): string {
  return text(row.source) || text(row.platform) || "ebay";
}

function normalizeItemType(raw: string): string {
  return raw.trim().toLowerCase().replace(/[_]+/g, "-");
}

function itemTypeMatches(rowType: string, wanted: string): boolean {
  const a = normalizeItemType(rowType);
  const b = normalizeItemType(wanted);
  if (!b) return true;
  if (!a || a === "unknown" || a === "all") return true;
  return a === b || a.includes(b) || b.includes(a);
}

function aggregateRow(row: Record<string, unknown>): WhitelistStatRow | null {
  const median = num(row.median_price) ?? num(row.price);
  const sample = num(row.sample_size);
  if (median === null || median <= 0) return null;
  if (sample !== null && sample <= 0) return null;
  // Listing-level leftovers have a listing price but no sample_size.
  if (sample === null && num(row.median_price) === null) return null;
  return {
    brand: text(row.brand),
    item_type: text(row.item_type) || "unknown",
    source: sourceOf(row),
    sample_size: sample ?? 1,
    median_price: median,
    p25: num(row.p25),
    p75: num(row.p75),
    trimmed_mean: num(row.trimmed_mean),
    updated_at: text(row.updated_at) || text(row.date_scraped) || null,
  };
}

function foldListingRows(rows: Record<string, unknown>[]): WhitelistStatRow[] {
  const groups = new Map<string, { brand: string; item_type: string; source: string; prices: number[] }>();
  for (const row of rows) {
    if (num(row.sample_size) !== null || num(row.median_price) !== null) continue;
    const price = num(row.price);
    const brand = text(row.brand);
    if (price === null || !brand) continue;
    const item_type = text(row.item_type) || "unknown";
    const source = sourceOf(row);
    const key = `${brand}\t${item_type}\t${source}`;
    const group = groups.get(key) ?? { brand, item_type, source, prices: [] };
    group.prices.push(price);
    groups.set(key, group);
  }

  const out: WhitelistStatRow[] = [];
  for (const group of groups.values()) {
    const stats: PriceStats | null = computePriceStats(group.prices);
    if (!stats) continue;
    out.push({
      brand: group.brand,
      item_type: group.item_type,
      source: group.source,
      sample_size: stats.count,
      median_price: stats.median,
      p25: stats.p25,
      p75: stats.p75,
      trimmed_mean: stats.trimmed,
      updated_at: null,
    });
  }
  return out;
}

/** Prefer Marginn sold, then eBay sold (Insights), then eBay active asking. */
export function pickPreferredWhitelistRow(rows: WhitelistStatRow[]): WhitelistStatRow | null {
  const order = ["marginn", "ebay_sold", "ebay"];
  for (const source of order) {
    const hit = rows.find((r) => r.source === source && r.sample_size > 0);
    if (hit) return hit;
  }
  return rows[0] ?? null;
}

export function whitelistLookupFromRows(
  rawRows: unknown,
  brand: string,
  itemType: string,
): WhitelistLookup {
  const rows = asRows(rawRows);
  const brandNeedle = brand.trim().toLowerCase();
  const matched = rows.filter((row) => text(row.brand).toLowerCase() === brandNeedle);
  const typed = matched.filter((row) => itemTypeMatches(text(row.item_type), itemType));
  const pool = typed.length > 0 ? typed : matched;

  const aggregates = pool.map(aggregateRow).filter((row): row is WhitelistStatRow => row !== null);
  const folded = foldListingRows(pool);
  const combined = [...aggregates, ...folded];

  return {
    brand: brand.trim(),
    item_type: itemType.trim() || "unknown",
    rows: combined,
    preferred: pickPreferredWhitelistRow(combined),
  };
}

export async function readItemWhitelist(
  client: WhitelistReadClient,
  brand: string,
  itemType: string,
): Promise<WhitelistLookup> {
  const empty: WhitelistLookup = {
    brand: brand.trim(),
    item_type: itemType.trim() || "unknown",
    rows: [],
    preferred: null,
  };
  if (!brand.trim()) return empty;

  try {
    const { data, error } = await client
      .from("item_whitelist")
      .select(SELECT_COLS)
      .ilike("brand", brand.trim());
    if (error) {
      console.warn("[itemWhitelist] read failed", error.message);
      return empty;
    }
    return whitelistLookupFromRows(data, brand, itemType);
  } catch (e) {
    console.warn("[itemWhitelist] read exception", e instanceof Error ? e.message : "unknown");
    return empty;
  }
}
