/**
 * Marginn's own sold prices for the whitelist (source = marginn).
 * Reads first-party tables only. Missing tables are skipped.
 */
import { itemTypeFromTitle } from "./itemTypeFromTitle.ts";
import { matchWhitelistBrand, WHITELIST_BRANDS } from "./whitelistBrands.ts";
import { computePriceStats, isValidWhitelistPrice, type PriceStats } from "./whitelistStats.ts";

export type SoldPricePoint = {
  brand: string;
  item_type: string;
  price: number;
};

export type MarginnWhitelistRow = {
  brand: string;
  item_type: string;
  source: "marginn";
  stats: PriceStats;
};

type QueryResult = { data: unknown; error: { message: string } | null };

/** Minimal PostgREST-style client (supabase-js). */
export type SoldQueryClient = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: string) => any;
};

function asRows(data: unknown): Record<string, unknown>[] {
  if (!Array.isArray(data)) return [];
  return data.filter((row): row is Record<string, unknown> => !!row && typeof row === "object");
}

function num(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return isValidWhitelistPrice(n) ? Math.round(n * 100) / 100 : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function itemTypeFor(explicit: string, title: string, category: string): string {
  const fromTitle = itemTypeFromTitle(title || category || explicit);
  if (fromTitle !== "unknown") return fromTitle;
  const raw = (explicit || category).trim().toLowerCase();
  if (!raw || raw === "high" || raw === "med" || raw === "low") return "unknown";
  return raw;
}

export function soldPointsFromScanRows(rows: Record<string, unknown>[]): SoldPricePoint[] {
  const out: SoldPricePoint[] = [];
  for (const row of rows) {
    const price = num(row.sold_price_gbp);
    const brand = matchWhitelistBrand(text(row.brand_name));
    if (price === null || !brand) continue;
    const explicit = text(row.item_type);
    out.push({
      brand,
      item_type: itemTypeFor(explicit, explicit, text(row.item_type_bucket)),
      price,
    });
  }
  return out;
}

export function soldPointsFromListingRows(
  rows: Record<string, unknown>[],
  priceKey: string,
): SoldPricePoint[] {
  const out: SoldPricePoint[] = [];
  for (const row of rows) {
    const price = num(row[priceKey]);
    const title = text(row.title);
    const brand = matchWhitelistBrand(text(row.brand) || title);
    if (price === null || !brand) continue;
    out.push({
      brand,
      item_type: itemTypeFor(text(row.item_type), title, text(row.category)),
      price,
    });
  }
  return out;
}

export function aggregateMarginnSold(points: SoldPricePoint[]): MarginnWhitelistRow[] {
  const groups = new Map<string, number[]>();
  for (const point of points) {
    if (!WHITELIST_BRANDS.includes(point.brand as (typeof WHITELIST_BRANDS)[number])) continue;
    const key = `${point.brand}\t${point.item_type}`;
    const list = groups.get(key) ?? [];
    list.push(point.price);
    groups.set(key, list);
  }

  const rows: MarginnWhitelistRow[] = [];
  for (const [key, prices] of groups) {
    const tab = key.indexOf("\t");
    const brand = key.slice(0, tab);
    const item_type = key.slice(tab + 1);
    const stats = computePriceStats(prices);
    if (!brand || !item_type || !stats) continue;
    rows.push({ brand, item_type, source: "marginn", stats });
  }
  return rows;
}

async function runQuery(
  label: string,
  query: PromiseLike<QueryResult>,
): Promise<Record<string, unknown>[]> {
  try {
    const { data, error } = await query;
    if (error) {
      console.warn("[marginnSold] skip", label, error.message);
      return [];
    }
    return asRows(data);
  } catch (e) {
    console.warn("[marginnSold] skip", label, e instanceof Error ? e.message : "unknown");
    return [];
  }
}

/** Load sold prices from Marginn tables. Tables that are absent are ignored. */
export async function loadMarginnSoldPoints(client: SoldQueryClient): Promise<SoldPricePoint[]> {
  const points: SoldPricePoint[] = [];

  const scans = await runQuery(
    "scans",
    client.from("scans").select("brand_name, sold_price_gbp, item_type_bucket").not(
      "sold_price_gbp",
      "is",
      null,
    ).gt("sold_price_gbp", 0.5),
  );
  points.push(...soldPointsFromScanRows(scans));

  const marketplace = await runQuery(
    "charity_marketplace_listings",
    client.from("charity_marketplace_listings").select(
      "brand, title, category, price_gbp, status",
    ).eq("status", "sold"),
  );
  points.push(...soldPointsFromListingRows(marketplace, "price_gbp"));

  const workflow = await runQuery(
    "charity_workflow_listings",
    client.from("charity_workflow_listings").select("title, price_gbp, workflow_status").eq(
      "workflow_status",
      "sold",
    ),
  );
  points.push(...soldPointsFromListingRows(workflow, "price_gbp"));

  const priced = await runQuery(
    "charity_priced_items",
    client.from("charity_priced_items").select(
      "brand, category, style, suggested_price_gbp, sold_at",
    ).not("sold_at", "is", null).gt("suggested_price_gbp", 0.5),
  );
  for (const row of priced) {
    const price = num(row.suggested_price_gbp);
    const brand = matchWhitelistBrand(text(row.brand) || text(row.style));
    if (price === null || !brand) continue;
    points.push({
      brand,
      item_type: itemTypeFor("", text(row.style), text(row.category)),
      price,
    });
  }

  return points;
}

export async function buildMarginnWhitelistRows(
  client: SoldQueryClient,
): Promise<MarginnWhitelistRow[]> {
  const points = await loadMarginnSoldPoints(client);
  return aggregateMarginnSold(points);
}
