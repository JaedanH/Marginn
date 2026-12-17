import { giftAidClaimValue, type GiftAidSale } from './giftAid.ts';
import type { ScopedShop } from './rbac.ts';
import type { WorkflowListing } from './workflow.ts';

export interface HqFilters {
  region: string;
  shopId: string;
  from: string;
  to: string;
}

export interface ShopComparison {
  shopId: string;
  name: string;
  region: string;
  revenueGbp: number;
  listed: number;
  active: number;
  sold: number;
  sellThrough: number | null;
  averageSaleGbp: number | null;
  giftAidGbp: number;
}

export interface HqReport {
  revenueGbp: number;
  listed: number;
  active: number;
  sold: number;
  sellThrough: number | null;
  averageSaleGbp: number | null;
  giftAidGbp: number;
  shops: ShopComparison[];
}

function inRange(iso: string, fromMs: number, toMs: number): boolean {
  const value = Date.parse(iso);
  return Number.isFinite(value) && value >= fromMs && value <= toMs;
}

function ratio(sold: number, active: number): number | null {
  const base = sold + active;
  if (base === 0) return null;
  return Math.round((sold / base) * 1000) / 10;
}

export function buildHqReport(
  shops: readonly ScopedShop[],
  listings: readonly WorkflowListing[],
  sales: readonly GiftAidSale[],
  filters: HqFilters,
): HqReport {
  const fromMs = Date.parse(`${filters.from}T00:00:00.000Z`);
  const toMs = Date.parse(`${filters.to}T23:59:59.999Z`);
  const chosen = shops.filter((shop) => {
    if (filters.region !== 'all' && shop.region !== filters.region) return false;
    if (filters.shopId !== 'all' && shop.id !== filters.shopId) return false;
    return true;
  });
  const rows = chosen.map((shop) => {
    const mine = listings.filter((row) => row.shopId === shop.id);
    const listed = mine.filter((row) => inRange(row.createdAt, fromMs, toMs));
    const soldRows = mine.filter((row) => row.status === 'sold' && inRange(row.updatedAt, fromMs, toMs));
    const active = mine.filter((row) => row.status === 'active').length;
    const revenue = soldRows.reduce((sum, row) => sum + row.priceGbp, 0);
    const giftSales = sales.filter((row) => row.shopId === shop.id && inRange(row.soldAt, fromMs, toMs));
    const giftAid = giftSales.reduce((sum, row) => sum + giftAidClaimValue(row.netProceedsGbp), 0);
    return {
      shopId: shop.id,
      name: shop.name,
      region: shop.region,
      revenueGbp: Math.round(revenue * 100) / 100,
      listed: listed.length,
      active,
      sold: soldRows.length,
      sellThrough: ratio(soldRows.length, active),
      averageSaleGbp: soldRows.length === 0 ? null : Math.round((revenue / soldRows.length) * 100) / 100,
      giftAidGbp: Math.round(giftAid * 100) / 100,
    };
  });
  const revenueGbp = Math.round(rows.reduce((sum, row) => sum + row.revenueGbp, 0) * 100) / 100;
  const sold = rows.reduce((sum, row) => sum + row.sold, 0);
  const active = rows.reduce((sum, row) => sum + row.active, 0);
  const giftAidGbp = Math.round(rows.reduce((sum, row) => sum + row.giftAidGbp, 0) * 100) / 100;
  return {
    revenueGbp,
    listed: rows.reduce((sum, row) => sum + row.listed, 0),
    active,
    sold,
    sellThrough: ratio(sold, active),
    averageSaleGbp: sold === 0 ? null : Math.round((revenueGbp / sold) * 100) / 100,
    giftAidGbp,
    shops: rows,
  };
}

function cell(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function hqComparisonCsv(report: HqReport): string {
  const header = ['Shop', 'Region', 'Revenue GBP', 'Listed', 'Active stock', 'Sold', 'Sell-through %', 'Average sale GBP', 'Gift Aid GBP'];
  const lines = [header.join(',')];
  for (const row of report.shops) {
    lines.push([
      cell(row.name),
      cell(row.region),
      row.revenueGbp.toFixed(2),
      row.listed,
      row.active,
      row.sold,
      row.sellThrough == null ? '' : row.sellThrough.toFixed(1),
      row.averageSaleGbp == null ? '' : row.averageSaleGbp.toFixed(2),
      row.giftAidGbp.toFixed(2),
    ].join(','));
  }
  return `${lines.join('\n')}\n`;
}

export function practiceShops(activeShopId: string): ScopedShop[] {
  return [
    { id: activeShopId, name: 'Bristol', region: 'South West' },
    { id: 'practice-leeds', name: 'Leeds', region: 'North' },
    { id: 'practice-cardiff', name: 'Cardiff', region: 'Wales' },
  ];
}
