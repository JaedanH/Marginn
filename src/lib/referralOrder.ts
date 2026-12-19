/** Live referrals use date_referred. created_at is added by migration when missing. */
export const REFERRAL_ORDER_COLUMN = 'date_referred';

export interface ReferralWhenRow {
  created_at?: string | null;
  date_referred?: string | null;
}

/** First usable referral timestamp, or null when both fields are missing/blank. */
export function referralWhen(row: ReferralWhenRow): string | null {
  const raw = (row.date_referred ?? '').trim() || (row.created_at ?? '').trim();
  return raw || null;
}

/**
 * Display date for referral history. Never throws `RangeError: Invalid time value`.
 * Missing or unparseable values show an em dash.
 */
export function formatReferralDate(row: ReferralWhenRow, fallback = '—'): string {
  const raw = referralWhen(row);
  if (!raw) return fallback;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return parsed.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
