/** Parse `profiles.scans_reset_date` from PostgREST (date or timestamp text). */

const DATE_ONLY = /^(\d{4}-\d{2}-\d{2})/;

/**
 * Live rows can be `2027-01-01` or `2027-01-01 00:00:00`.
 * Appending `T00:00:00Z` to the timestamp form produces Invalid Date.
 */
export function parseProfileResetDate(raw: string | null | undefined): Date | null {
  if (raw == null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  const dateOnly = DATE_ONLY.exec(trimmed)?.[1];
  if (dateOnly) {
    const utc = new Date(`${dateOnly}T00:00:00Z`);
    return Number.isNaN(utc.getTime()) ? null : utc;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function utcDateOnly(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/**
 * Next monthly reset date after `today`, walking forward from `resetDay`.
 * Returns null instead of throwing `RangeError: Invalid time value`.
 */
export function nextMonthlyResetIso(resetDay: Date, today: Date): string | null {
  if (Number.isNaN(resetDay.getTime()) || Number.isNaN(today.getTime())) return null;
  let next = utcDateOnly(resetDay);
  const todayUtc = utcDateOnly(today);
  while (next <= todayUtc) {
    next = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 1));
    if (Number.isNaN(next.getTime())) return null;
  }
  return next.toISOString().slice(0, 10);
}
