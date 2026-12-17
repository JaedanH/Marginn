import { publishToEbaySandbox } from '../charity/ebaySell';
import { supabase } from '../supabaseClient';
import { publishOfficial } from './channelClient.ts';
import {
  channelAccess,
  classifyEbaySell,
  unconnectedReason,
  type AdapterResult,
  type MarketplaceId,
  type WorkflowListing,
} from './workflow.ts';

/**
 * Official APIs only. eBay goes through the existing Sell API edge function
 * (sandbox unless that function is explicitly in production). Every other
 * marketplace stays not_connected until an official integration exists.
 * Signed-out browsers do not call the function: there is no credential to send.
 */
export async function attemptExport(listing: WorkflowListing, marketplace: MarketplaceId): Promise<AdapterResult> {
  if (channelAccess(marketplace) === 'partner') {
    return { status: 'not_connected', failureReason: unconnectedReason(marketplace), externalId: null };
  }
  if (marketplace === 'shopify' || marketplace === 'etsy') {
    return publishOfficial(listing, marketplace);
  }
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session?.access_token) {
      return {
        status: 'not_connected',
        failureReason: 'Sign in to reach the eBay Sell API. Nothing was published and nothing was scraped.',
        externalId: null,
      };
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
  } catch (err) {
    const message = err instanceof Error ? err.message : 'eBay could not be reached.';
    return {
      status: 'failed',
      failureReason: `${message} Nothing was published and nothing was scraped.`,
      externalId: null,
    };
  }
}
