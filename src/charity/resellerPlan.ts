/**
 * Reseller Pro list price. Shops stay free.
 * The app does not start a live subscription. stripe-checkout will only
 * create this plan with a Stripe test secret (sk_test_).
 */
export const RESELLER_PRO_MONTHLY_GBP = 3.99;
export const RESELLER_PRO_MONTHLY_PENCE = 399;
export const RESELLER_PRO_PRICE_LABEL = '£3.99';
export const RESELLER_PRO_PERIOD = '/month';
export const RESELLER_PRO_NOT_BILLABLE =
  'Not billed yet. Stripe test mode only. No live charge.';
