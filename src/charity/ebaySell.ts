import { supabaseFunctionUrl } from '../lib/supabaseFunctions';
import { edgeFunctionAuthHeaders } from '../supabaseClient';

export type EbaySellResult = {
  mode: 'sandbox' | 'unconfigured' | 'refused';
  published: boolean;
  listingId: string;
  note: string;
};

/** Withdraw an offer when the item sells or is reserved on Marginn. No-ops when unconfigured. */
export async function withdrawEbayOffer(offerId: string): Promise<string> {
  if (!offerId) return 'eBay was not updated. The shop is not connected, so there is no offer to withdraw.';
  try {
    const headers = await edgeFunctionAuthHeaders();
    const response = await fetch(supabaseFunctionUrl('ebay-sell'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'withdraw', offerId }),
    });
    const body = await response.json() as { note?: string };
    return body.note ?? 'eBay withdraw did not complete.';
  } catch {
    return 'eBay sandbox was not reached. The other channel was not withdrawn. Nothing was scraped.';
  }
}

/** Cross-list via the ebay-sell edge function. Sandbox by default. Never scrapes. */
export async function publishToEbaySandbox(input: {
  title: string;
  description: string;
  priceGbp: number;
}): Promise<EbaySellResult> {
  try {
    const headers = await edgeFunctionAuthHeaders();
    const response = await fetch(supabaseFunctionUrl('ebay-sell'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'publish', ...input }),
    });
    const body = await response.json() as EbaySellResult & { error?: string };
    if (!response.ok) {
      return {
        mode: 'unconfigured',
        published: false,
        listingId: '',
        note: body.error ?? body.note ?? 'eBay sandbox publish was not completed.',
      };
    }
    return {
      mode: body.mode ?? 'sandbox',
      published: body.published === true,
      listingId: body.listingId ?? '',
      note: body.note ?? 'eBay sandbox did not publish.',
    };
  } catch {
    return {
      mode: 'unconfigured',
      published: false,
      listingId: '',
      note: 'eBay sandbox was not reached. The Marginn listing is saved. No scrape was attempted.',
    };
  }
}
