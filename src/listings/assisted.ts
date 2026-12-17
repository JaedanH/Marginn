import { MARKETPLACE_LABEL, type MarketplaceId, type WorkflowListing } from './workflow.ts';

export function assistedClipboard(listing: WorkflowListing): string {
  const specifics = [
    listing.specifics.brand && `Brand: ${listing.specifics.brand}`,
    listing.specifics.size && `Size: ${listing.specifics.size}`,
    listing.specifics.condition && `Condition: ${listing.specifics.condition}`,
    listing.specifics.category && `Category: ${listing.specifics.category}`,
    listing.tracking.sku && `SKU: ${listing.tracking.sku}`,
  ].filter(Boolean);
  return [
    listing.title,
    '',
    listing.description || listing.title,
    '',
    `Price: £${listing.priceGbp.toFixed(2)}`,
    ...specifics,
  ].join('\n');
}

export function assistedCsv(listing: WorkflowListing): string {
  const header = ['title', 'description', 'price_gbp', 'brand', 'size', 'condition', 'category', 'sku', 'shop_code'];
  const values = [
    listing.title,
    listing.description,
    listing.priceGbp.toFixed(2),
    listing.specifics.brand,
    listing.specifics.size,
    listing.specifics.condition,
    listing.specifics.category,
    listing.tracking.sku,
    listing.tracking.shopCode,
  ].map((value) => {
    const text = String(value ?? '');
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  });
  return `${header.join(',')}\n${values.join(',')}\n`;
}

export function assistedDelistReminder(listing: WorkflowListing, marketplace: MarketplaceId): string {
  const label = MARKETPLACE_LABEL[marketplace];
  return `${listing.title} sold. Take it down on ${label} yourself. ${label} has no open listing API, so Marginn cannot delist it. SKU ${listing.tracking.sku || listing.id}.`;
}

export function partnerApiLabel(marketplace: MarketplaceId): string {
  return `${MARKETPLACE_LABEL[marketplace]}: partner API required. Assisted Export only. Nothing is posted automatically and nothing is scraped.`;
}
