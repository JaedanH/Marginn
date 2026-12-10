import type { Session } from '@supabase/supabase-js';
import { edgeFunctionAuthHeaders } from '../supabaseClient';
import { supabaseFunctionUrl } from '../lib/supabaseFunctions';
import { encodeImageForScan } from '../lib/scanEdgeResponse';
import {
  categoryFromItemType,
  conditionFromGrade,
  type ShopCategory,
  type ShopCondition,
} from './pricingGuide';

export type IdentificationSource = 'analyse-item' | 'staff' | 'unavailable' | 'barcode';

/**
 * Result of the identification interface.
 * Live online value is set only from scraped marketplace averages.
 * Brand-table fallbacks (including the £40 baseline inside analyse-item)
 * are intentionally dropped.
 */
export interface CharityIdentification {
  status: 'identified' | 'unavailable';
  source: IdentificationSource;
  category: ShopCategory | null;
  brand: string;
  style: string;
  condition: ShopCondition | null;
  sizeLabel: string;
  itemType: string;
  note: string;
  liveOnlineValueGbp: number | null;
  imageUrl: string | null;
}

function unavailable(note: string): CharityIdentification {
  return {
    status: 'unavailable',
    source: 'unavailable',
    category: null,
    brand: '',
    style: '',
    condition: null,
    sizeLabel: '',
    itemType: '',
    note,
    liveOnlineValueGbp: null,
    imageUrl: null,
  };
}

function platformAverage(row: unknown): number | null {
  if (!row || typeof row !== 'object') return null;
  const scraped = (row as { scraped?: unknown }).scraped === true;
  const avg = Number((row as { avg?: unknown }).avg);
  if (!scraped || !Number.isFinite(avg) || avg <= 0) return null;
  return avg;
}

/** Median of platforms that actually scraped a price. Ignores brand baselines. */
export function liveOnlineValueFromPayload(data: Record<string, unknown>): number | null {
  const live = data.livePrices;
  if (!live || typeof live !== 'object') return null;
  const prices = ['ebay', 'vinted', 'depop']
    .map((key) => platformAverage((live as Record<string, unknown>)[key]))
    .filter((n): n is number => n != null)
    .sort((a, b) => a - b);
  if (prices.length === 0) return null;
  const mid = Math.floor(prices.length / 2);
  const value =
    prices.length % 2 === 1 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2;
  return Math.round(value);
}

function cleanText(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const lower = text.toLowerCase();
  if (lower === 'unknown' || lower === 'unknown brand' || lower === 'n/a' || lower === 'none') {
    return '';
  }
  return text;
}

export function identificationFromAnalysePayload(
  data: Record<string, unknown>,
): CharityIdentification {
  const ai = (data.ai && typeof data.ai === 'object' ? data.ai : data) as Record<string, unknown>;
  const brand = cleanText(ai.brand_name ?? data.brand_name);
  const style = cleanText(ai.style);
  const sizeLabel = cleanText(ai.size_label);
  const itemType = cleanText(ai.item_type);
  const categoryHint = cleanText(ai.category);
  const category = categoryFromItemType(itemType, categoryHint);
  const condition = conditionFromGrade(String(ai.condition_grade ?? data.condition_grade ?? ''));
  const liveOnlineValueGbp = liveOnlineValueFromPayload(data);
  const imageUrl = typeof data.imageUrl === 'string' && data.imageUrl.startsWith('http')
    ? data.imageUrl
    : null;

  const parts = [
    category ? 'Category, condition, and any readable brand were read from the photo.' : 'The photo was read, but the category still needs a person to choose it.',
    liveOnlineValueGbp == null
      ? 'No sold prices came back from the marketplaces, so the online figure is left blank.'
      : 'A sold-price estimate came back and is shown as the online value.',
  ];

  return {
    status: 'identified',
    source: 'analyse-item',
    category,
    brand,
    style,
    condition,
    sizeLabel,
    itemType,
    note: parts.join(' '),
    liveOnlineValueGbp,
    imageUrl,
  };
}

export async function identifyCharityItem(input: {
  file: File;
  session: Session | null;
  userId: string | null;
}): Promise<CharityIdentification> {
  if (!input.session?.access_token || !input.userId) {
    return unavailable(
      'Photo identification runs once you are signed in. Until then, choose the category and condition yourself. No price has been guessed from this photo.',
    );
  }

  let url: string;
  try {
    url = supabaseFunctionUrl('analyse-item');
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Supabase URL is not configured.';
    return unavailable(message);
  }

  try {
    const encoded = await encodeImageForScan(input.file);
    const headers = await edgeFunctionAuthHeaders({ session: input.session });
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        image_base64: encoded.base64,
        image_type: encoded.mimeType,
        buy_price: 0,
        mode: 'charity',
        stream: false,
        charity_floor: true,
        user_id: input.userId,
      }),
    });

    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
      const message =
        payload && typeof payload.error === 'string'
          ? payload.error
          : `Identification failed (${response.status}). Choose the category yourself. No price has been invented.`;
      return unavailable(message);
    }
    if (!payload || typeof payload.error === 'string') {
      return unavailable(
        typeof payload?.error === 'string'
          ? payload.error
          : 'Identification returned an empty result. Choose the category yourself.',
      );
    }
    return identificationFromAnalysePayload(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Identification could not be reached.';
    return unavailable(
      `${message} Choose the category and condition yourself. No price has been invented for this photo.`,
    );
  }
}
