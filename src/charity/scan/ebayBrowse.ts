import { edgeFunctionAuthHeaders } from '../../supabaseClient';
import { supabaseFunctionUrl } from '../../lib/supabaseFunctions';

export interface EbayActiveQuote {
  /** Estimated sold price for pre-owned searches, otherwise the asking median. */
  medianGbp: number | null;
  lowGbp: number | null;
  highGbp: number | null;
  activeAskingMedianGbp: number | null;
  activeAskingLowGbp: number | null;
  activeAskingHighGbp: number | null;
  estimatedSold: boolean;
  count: number;
  note: string;
}

/** Calls the ebay-browse edge function. Returns an empty quote if it is not deployed or has no key. */
export async function fetchEbayActiveMedian(query: string): Promise<EbayActiveQuote> {
  if (query.trim().length < 2) {
    return {
      medianGbp: null,
      lowGbp: null,
      highGbp: null,
      activeAskingMedianGbp: null,
      activeAskingLowGbp: null,
      activeAskingHighGbp: null,
      estimatedSold: false,
      count: 0,
      note: 'Not enough text to search eBay.',
    };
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
      active_asking_median_gbp?: number | null;
      active_asking_low_gbp?: number | null;
      active_asking_high_gbp?: number | null;
      estimated_sold?: boolean;
      count?: number;
      note?: string;
      error?: string;
    };
    if (!response.ok) {
      return {
        medianGbp: null,
        lowGbp: null,
        highGbp: null,
        activeAskingMedianGbp: null,
        activeAskingLowGbp: null,
        activeAskingHighGbp: null,
        estimatedSold: false,
        count: 0,
        note: body.error ?? `eBay Browse HTTP ${response.status}`,
      };
    }
    return {
      medianGbp: typeof body.median_gbp === 'number' ? body.median_gbp : null,
      lowGbp: typeof body.low_gbp === 'number' ? body.low_gbp : null,
      highGbp: typeof body.high_gbp === 'number' ? body.high_gbp : null,
      activeAskingMedianGbp: typeof body.active_asking_median_gbp === 'number' ? body.active_asking_median_gbp : null,
      activeAskingLowGbp: typeof body.active_asking_low_gbp === 'number' ? body.active_asking_low_gbp : null,
      activeAskingHighGbp: typeof body.active_asking_high_gbp === 'number' ? body.active_asking_high_gbp : null,
      estimatedSold: body.estimated_sold === true,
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
      activeAskingMedianGbp: null,
      activeAskingLowGbp: null,
      activeAskingHighGbp: null,
      estimatedSold: false,
      count: 0,
      note: unreachable
        ? 'eBay Browse was not reached, so the seed table is used.'
        : message || 'eBay Browse was not called.',
    };
  }
}
