import { lookupCatalogue, parseBarcode } from '../../../supabase/functions/_shared/mediaCatalogue';
import type { MediaRecord } from '../../../supabase/functions/_shared/mediaCatalogue';

export type { MediaRecord } from '../../../supabase/functions/_shared/mediaCatalogue';

/**
 * Prefer the lookup-media edge function so MusicBrainz gets a real User-Agent.
 * If that function is not deployed yet, call the same public APIs from the browser.
 */
export async function lookupMedia(raw: string): Promise<MediaRecord> {
  const parsed = parseBarcode(raw);
  if (!parsed.ok) throw new Error(parsed.error);
  const fromEdge = await lookupFromEdge(parsed.code);
  if (fromEdge) return fromEdge;
  return lookupCatalogue(parsed);
}

async function lookupFromEdge(code: string): Promise<MediaRecord | null> {
  try {
    const [{ supabaseFunctionUrl }, { edgeFunctionAuthHeaders }] = await Promise.all([
      import('../../lib/supabaseFunctions'),
      import('../../supabaseClient'),
    ]);
    const headers = await edgeFunctionAuthHeaders();
    const response = await fetch(supabaseFunctionUrl('lookup-media'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ code }),
      // Games and DVDs wait on MusicBrainz, then an eBay Browse GTIN lookup.
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 400) {
      const body = await response.json().catch(() => null) as { error?: string } | null;
      if (body?.error) throw new Error(body.error);
      return null;
    }
    if (!response.ok) return null;
    const body = await response.json() as { ok?: boolean; record?: unknown };
    if (!body.ok || !isMediaRecord(body.record)) return null;
    return body.record;
  } catch (err) {
    if (err instanceof Error && /check digit|ISBN|barcode|UPC|EAN/i.test(err.message)) throw err;
    return null;
  }
}

function isMediaRecord(value: unknown): value is MediaRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<MediaRecord>;
  return typeof record.code === 'string'
    && typeof record.title === 'string'
    && typeof record.format === 'string'
    && typeof record.source === 'string';
}
