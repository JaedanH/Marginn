import { publishToEbaySandbox } from '../charity/ebaySell';
import {
  classifyEbaySell,
  unconnectedReason,
  type AdapterResult,
  type MarketplaceId,
  type WorkflowListing,
} from './workflow';

/**
 * Official APIs only. eBay goes through the existing Sell API edge function
 * (sandbox unless that function is explicitly in production). Every other
 * marketplace stays not_connected until an official integration exists.
 */
export async function attemptExport(listing: WorkflowListing, marketplace: MarketplaceId): Promise<AdapterResult> {
  if (marketplace !== 'ebay') {
    return { status: 'not_connected', failureReason: unconnectedReason(marketplace), externalId: null };
  }
  const outcome = await publishToEbaySandbox({
    title: listing.title,
    description: listing.description || listing.title,
    priceGbp: listing.priceGbp,
  });
  const mode = outcome.mode === 'sandbox' || outcome.mode === 'unconfigured' || outcome.mode === 'refused'
    ? outcome.mode
    : 'production';
  return classifyEbaySell({
    mode,
    published: outcome.published,
    listingId: outcome.listingId,
    note: outcome.note,
  });
}
