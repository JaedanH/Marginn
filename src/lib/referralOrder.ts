/** Live referrals use date_referred. created_at is added by migration when missing. */
export const REFERRAL_ORDER_COLUMN = 'date_referred';

export function referralWhen(row: { created_at?: string | null; date_referred?: string | null }): string {
  return row.date_referred || row.created_at || new Date().toISOString();
}
