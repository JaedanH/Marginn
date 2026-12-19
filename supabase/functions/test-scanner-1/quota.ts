/** Same scan-quota rules as `check_scan_limit` on scans insert. */

export interface QuotaProfile {
  plan?: string | null;
  scans_limit?: number | null;
  token_balance?: number | null;
}

export function scanQuotaBlock(profile: QuotaProfile | null): string | null {
  if (!profile) return null;
  const plan = String(profile.plan ?? "free").trim().toLowerCase();
  if (plan === "trader" || plan === "pro") return null;
  if (plan === "drop_in" || plan === "drop-in") {
    if (Number(profile.token_balance ?? 0) < 1) return "Insufficient token balance";
    return null;
  }
  if (Number(profile.scans_limit ?? 0) <= 0) return "Scan limit reached";
  return null;
}

export function quotaPlanKind(plan: string | null | undefined): "unlimited" | "drop_in" | "limited" {
  const value = String(plan ?? "free").trim().toLowerCase();
  if (value === "trader" || value === "pro") return "unlimited";
  if (value === "drop_in" || value === "drop-in") return "drop_in";
  return "limited";
}
