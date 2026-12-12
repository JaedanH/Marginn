import { edgeFunctionAuthHeaders } from '../../supabaseClient';
import { supabaseFunctionUrl } from '../../lib/supabaseFunctions';

export interface EbayActiveQuote {
  medianGbp: number | null;
  lowGbp: number | null;
  highGbp: number | null;
  count: number;
  note: string;
}

/** Calls the ebay-browse edge function. Returns an empty quote if it is not deployed or has no key. */
export async function fetchEbayActiveMedian(query: string): Promise<EbayActiveQuote> {
  if (query.trim().length < 2) {
    return { medianGbp: null, lowGbp: null, highGbp: null, count: 0, note: 'Not enough text to search eBay.' };
  }
  try {
    const headers = await edgeFunctionAuthHeaders();
    const response = await fetch(supabaseFunctionUrl('ebay-browse'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ query }),
    });
    const body = await response.json() as {
      median_gbp?: number | null;
      low_gbp?: number | null;
      high_gbp?: number | null;
      count?: number;
      note?: string;
      error?: string;
    };
    if (!response.ok) {
      return { medianGbp: null, lowGbp: null, highGbp: null, count: 0, note: body.error ?? `eBay Browse HTTP ${response.status}` };
    }
    return {
      medianGbp: typeof body.median_gbp === 'number' ? body.median_gbp : null,
      lowGbp: typeof body.low_gbp === 'number' ? body.low_gbp : null,
      highGbp: typeof body.high_gbp === 'number' ? body.high_gbp : null,
      count: body.count ?? 0,
      note: body.note ?? '',
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    const unreachable = /failed to fetch|network|not resolved|load failed/i.test(message);
    return {
      medianGbp: null,
      lowGbp: null,
      highGbp: null,
      count: 0,
      note: unreachable
        ? 'eBay Browse was not reached, so the seed table is used.'
        : message || 'eBay Browse was not called.',
    };
  }
}
