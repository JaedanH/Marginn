import { assistedDelistReminder } from './assisted.ts';
import { edgeFunctionAuthHeaders } from '../supabaseClient';
import { supabaseFunctionUrl } from '../lib/supabaseFunctions';
import { supabase } from '../supabaseClient';
import { channelAccess, MARKETPLACE_LABEL, type AdapterResult, type DelistRecord, type MarketplaceId, type WorkflowListing } from './workflow.ts';
import type { ChannelSale } from './delist.ts';

async function signedIn(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return Boolean(data.session?.access_token);
}

function offlineOfficial(marketplace: MarketplaceId, verb: 'publish' | 'delist'): AdapterResult & { detail: string } {
  const label = MARKETPLACE_LABEL[marketplace];
  const detail = verb === 'publish'
    ? `Sign in to reach the ${label} official API. Nothing was published and nothing was scraped.`
    : `Sign in to delist on the ${label} official API. Nothing was removed and nothing was scraped.`;
  return { status: 'not_connected', failureReason: detail, externalId: null, detail };
}

export async function publishOfficial(listing: WorkflowListing, marketplace: MarketplaceId): Promise<AdapterResult> {
  if (channelAccess(marketplace) !== 'official' || marketplace === 'ebay') {
    return { status: 'not_connected', failureReason: 'This channel is not published from here.', externalId: null };
  }
  if (!(await signedIn())) return offlineOfficial(marketplace, 'publish');
  const slug = marketplace === 'shopify' ? 'shopify-admin' : 'etsy-open';
  try {
    const headers = await edgeFunctionAuthHeaders();
    const response = await fetch(supabaseFunctionUrl(slug), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: marketplace === 'shopify' ? 'publish' : 'create',
        title: listing.title,
        description: listing.description || listing.title,
        priceGbp: listing.priceGbp,
        sku: listing.tracking.sku,
      }),
    });
    const body = await response.json() as { configured?: boolean; externalId?: string; note?: string; published?: boolean };
    if (body.published && body.externalId) {
      return { status: 'exported', failureReason: null, externalId: body.externalId };
    }
    const note = body.note || `${MARKETPLACE_LABEL[marketplace]} did not publish this listing.`;
    if (body.configured === false || /not connected|not set|sign in/i.test(note)) {
      return { status: 'not_connected', failureReason: note, externalId: null };
    }
    return { status: 'failed', failureReason: note, externalId: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'The channel could not be reached.';
    return { status: 'failed', failureReason: `${message} Nothing was published and nothing was scraped.`, externalId: null };
  }
}

export async function delistOfficial(
  listing: WorkflowListing,
  marketplace: MarketplaceId,
  externalId: string | null,
  at: string,
): Promise<DelistRecord> {
  const id = `${listing.id}:${marketplace}:${at}`;
  if (channelAccess(marketplace) === 'partner') {
    return {
      id,
      marketplace,
      externalId,
      status: 'manual_reminder',
      detail: assistedDelistReminder(listing, marketplace),
      at,
    };
  }
  if (!(await signedIn())) {
    const offline = offlineOfficial(marketplace, 'delist');
    return { id, marketplace, externalId, status: 'failed', detail: offline.detail, at };
  }
  const slug = marketplace === 'shopify' ? 'shopify-admin' : marketplace === 'etsy' ? 'etsy-open' : 'ebay-sell';
  const action = marketplace === 'etsy' ? 'deactivate' : marketplace === 'shopify' ? 'archive' : 'end';
  try {
    const headers = await edgeFunctionAuthHeaders();
    const response = await fetch(supabaseFunctionUrl(slug), {
      method: 'POST',
      headers,
      body: JSON.stringify({ action, externalId, offerId: externalId, listingId: externalId }),
    });
    const body = await response.json() as { ended?: boolean; note?: string; configured?: boolean };
    if (body.ended) {
      return { id, marketplace, externalId, status: 'delisted', detail: body.note || `Delisted on ${MARKETPLACE_LABEL[marketplace]}.`, at };
    }
    return {
      id,
      marketplace,
      externalId,
      status: 'failed',
      detail: body.note || `${MARKETPLACE_LABEL[marketplace]} did not confirm the delist. Nothing was scraped.`,
      at,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'The channel could not be reached.';
    return { id, marketplace, externalId, status: 'failed', detail: `${message} Nothing was removed and nothing was scraped.`, at };
  }
}

export async function syncSoldOrders(): Promise<{ configured: boolean; sales: ChannelSale[]; note: string }> {
  if (!(await signedIn())) {
    return {
      configured: false,
      sales: [],
      note: 'Sign in to sync sold orders from eBay, Shopify, and Etsy. Nothing was fetched and nothing was scraped.',
    };
  }
  const sales: ChannelSale[] = [];
  const notes: string[] = [];
  const calls: Array<{ marketplace: MarketplaceId; slug: string }> = [
    { marketplace: 'ebay', slug: 'ebay-sell' },
    { marketplace: 'shopify', slug: 'shopify-admin' },
    { marketplace: 'etsy', slug: 'etsy-open' },
  ];
  for (const call of calls) {
    try {
      const headers = await edgeFunctionAuthHeaders();
      const response = await fetch(supabaseFunctionUrl(call.slug), {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'orders' }),
      });
      const body = await response.json() as { configured?: boolean; note?: string; orders?: Array<{ sku?: string; orderId?: string }> };
      if (body.configured === false) notes.push(body.note || `${call.marketplace} is not connected.`);
      for (const order of body.orders ?? []) {
        if (!order.sku || !order.orderId) continue;
        sales.push({ sku: order.sku, marketplace: call.marketplace, orderId: order.orderId });
      }
    } catch {
      notes.push(`${call.marketplace} order sync was not reached.`);
    }
  }
  return {
    configured: notes.length < calls.length,
    sales,
    note: notes.length > 0 ? notes.join(' ') : 'Sold orders were read from the connected official APIs.',
  };
}
