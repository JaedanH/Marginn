/** Remaining scans shown on Settings, Billing, and the dashboard. */

export interface ScanQuotaProfile {
  plan?: string | null;
  scans_limit?: number | null;
}

const PLAN_FALLBACK: Record<string, number> = {
  free: 5,
  scout: 75,
  drop_in: 10,
};

export function isUnlimitedPlan(plan: string | null | undefined): boolean {
  return plan === 'trader' || plan === 'pro';
}

/** One remaining-scan figure. A missing profile uses the free allowance, not 0. */
export function scansRemaining(profile: ScanQuotaProfile | null | undefined): number {
  if (!profile) return PLAN_FALLBACK.free;
  if (typeof profile.scans_limit === 'number' && Number.isFinite(profile.scans_limit)) {
    return Math.max(0, profile.scans_limit);
  }
  const plan = profile.plan ?? 'free';
  return PLAN_FALLBACK[plan] ?? PLAN_FALLBACK.free;
}
