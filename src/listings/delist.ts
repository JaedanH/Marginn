import { channelAccess, type DelistRecord, type MarketplaceId, type WorkflowListing } from './workflow.ts';

export type SoldOn = MarketplaceId | 'marginn';

export interface DelistTarget {
  marketplace: MarketplaceId;
  externalId: string | null;
  access: 'official' | 'partner';
}

export function planDelists(listing: WorkflowListing, soldOn: SoldOn): DelistTarget[] {
  return listing.exports
    .filter((row) => row.status === 'exported' && row.marketplace !== soldOn)
    .map((row) => ({
      marketplace: row.marketplace,
      externalId: row.externalId,
      access: channelAccess(row.marketplace),
    }));
}

export function appendDelists(listing: WorkflowListing, records: DelistRecord[]): WorkflowListing {
  return { ...listing, delists: [...(listing.delists ?? []), ...records] };
}

export function latestDelist(listing: WorkflowListing, marketplace: MarketplaceId): DelistRecord | null {
  const rows = (listing.delists ?? []).filter((row) => row.marketplace === marketplace);
  return rows[rows.length - 1] ?? null;
}

export interface ChannelSale {
  sku: string;
  marketplace: MarketplaceId;
  orderId: string;
}

/** Match a channel's sold report to an active listing by SKU. */
export function matchChannelSales(
  listings: readonly WorkflowListing[],
  sales: readonly ChannelSale[],
): Array<{ listingId: string; marketplace: MarketplaceId; orderId: string }> {
  const matches: Array<{ listingId: string; marketplace: MarketplaceId; orderId: string }> = [];
  for (const sale of sales) {
    const sku = sale.sku.trim().toLowerCase();
    if (!sku) continue;
    const listing = listings.find((row) => row.status === 'active' && row.tracking.sku.trim().toLowerCase() === sku);
    if (!listing) continue;
    matches.push({ listingId: listing.id, marketplace: sale.marketplace, orderId: sale.orderId });
  }
  return matches;
}
