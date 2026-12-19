export const STAFF_ROLES = ['hq_admin', 'regional_manager', 'shop_manager', 'volunteer', 'trustee_readonly'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_LABEL: Record<StaffRole, string> = {
  hq_admin: 'HQ admin',
  regional_manager: 'Regional manager',
  shop_manager: 'Shop manager',
  volunteer: 'Volunteer',
  trustee_readonly: 'Trustee (read only)',
};

export type StaffAction =
  | 'view'
  | 'approve'
  | 'edit_price'
  | 'export'
  | 'delist'
  | 'reprice'
  | 'bulk_upload'
  | 'change_role'
  | 'download_report';

const WRITE = new Set<StaffAction>(['approve', 'edit_price', 'export', 'delist', 'reprice', 'bulk_upload', 'change_role']);

export function isStaffRole(value: string): value is StaffRole {
  return (STAFF_ROLES as readonly string[]).includes(value);
}

export function can(role: StaffRole, action: StaffAction): boolean {
  if (action === 'view' || action === 'download_report') return true;
  if (role === 'trustee_readonly') return false;
  if (action === 'change_role') return role === 'hq_admin' || role === 'regional_manager';
  if (role === 'volunteer') return action === 'bulk_upload' || action === 'export';
  return WRITE.has(action);
}

export interface StaffScope {
  shopId: string | null;
  region: string | null;
}

export interface ScopedShop {
  id: string;
  name: string;
  region: string;
}

/** HQ sees every shop. A region role sees that region. Shop roles see one shop. */
export function visibleShops(role: StaffRole, scope: StaffScope, shops: readonly ScopedShop[]): ScopedShop[] {
  if (role === 'hq_admin' || role === 'trustee_readonly') return [...shops];
  if (role === 'regional_manager') {
    const region = scope.region ?? '';
    return shops.filter((shop) => shop.region === region);
  }
  return shops.filter((shop) => shop.id === scope.shopId);
}

export function readOnlyReason(role: StaffRole): string | null {
  if (role !== 'trustee_readonly') return null;
  return 'Trustee access is read only. Approvals, price changes, exports, delists, and role changes stay with shop staff.';
}

/**
 * Donor names and home addresses.
 * chain_admin and hq_admin file the HMRC claim for the organisation.
 * A shop manager or volunteer sees donors of their own shop only.
 * Regional managers, trustees, and volunteers in other shops do not.
 */
export function canReadGiftAidDonor(role: string | null, scopeShopId: string | null, donorShopId: string): boolean {
  if (role === 'hq_admin' || role === 'chain_admin') return true;
  if ((role === 'volunteer' || role === 'shop_manager') && scopeShopId != null && donorShopId === scopeShopId) {
    return true;
  }
  return false;
}
