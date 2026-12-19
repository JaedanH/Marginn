import type { GiftAidDonor, GiftAidSale } from './giftAid.ts';
import type { StaffRole } from './rbac.ts';

export const LISTING_PARITY_MIGRATION = '20261217180000_listing_parity.sql';

export interface AuditEvent {
  id: string;
  at: string;
  actor: string;
  action: 'approve' | 'price_change' | 'export' | 'delist' | 'role_change';
  subject: string;
  detail: string;
  shopId: string;
}

export interface PracticeRosterRow {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  shopId: string;
  region: string;
}

const AUDIT_KEY = 'marginn.listing.audit.v1';
const ROLE_KEY = 'marginn.listing.practice-role.v1';
const GIFT_KEY = 'marginn.listing.gift-aid.v1';
const ROSTER_KEY = 'marginn.listing.roster.v1';

export function parityNotice(mode: 'practice' | 'missing'): string {
  if (mode === 'missing') {
    return `Channel connections, repricing history, roles, and Gift Aid are not in this database yet. Apply migration ${LISTING_PARITY_MIGRATION}. Until then this page keeps practice data on this browser.`;
  }
  return 'Practice data on this browser. Sign in to store channels, repricing, roles, and Gift Aid on the shop. Nothing was written to the live database from this screen.';
}

/** Banner for listing pages. The migration filenames appear only when those tables are missing. */
export function listingShellNotice(input: {
  source: 'local' | 'remote';
  notice: string | null;
  tablesMissing: boolean;
}): string | null {
  if (input.source === 'remote') return input.notice;
  const text = `${input.notice ?? ''} ${parityNotice(input.tablesMissing ? 'missing' : 'practice')}`.trim();
  return text.length > 0 ? text : null;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function loadAudit(): AuditEvent[] {
  const rows = readJson<AuditEvent[]>(AUDIT_KEY, []);
  return Array.isArray(rows) ? rows : [];
}

export function recordAudit(event: AuditEvent): AuditEvent[] {
  const next = [event, ...loadAudit()].slice(0, 200);
  sessionStorage.setItem(AUDIT_KEY, JSON.stringify(next));
  return next;
}

export function loadPracticeRole(): StaffRole {
  const value = sessionStorage.getItem(ROLE_KEY);
  if (
    value === 'hq_admin' || value === 'regional_manager' || value === 'shop_manager'
    || value === 'volunteer' || value === 'trustee_readonly'
  ) return value;
  return 'shop_manager';
}

export function savePracticeRole(role: StaffRole): void {
  sessionStorage.setItem(ROLE_KEY, role);
}

export function sampleDonors(activeShopId: string): GiftAidDonor[] {
  return [
    {
      id: 'donor-patel',
      title: 'Ms',
      firstName: 'Anita',
      lastName: 'Patel',
      house: '14',
      postcode: 'BS1 4ST',
      shopId: activeShopId,
      shopName: 'Bristol',
      region: 'South West',
    },
    {
      id: 'donor-okonkwo',
      title: 'Mr',
      firstName: 'Chidi',
      lastName: 'Okonkwo',
      house: '8 Oak Lane',
      postcode: 'LS1 4DY',
      shopId: 'practice-leeds',
      shopName: 'Leeds',
      region: 'North',
    },
  ];
}

export function sampleSales(activeShopId: string, nowMs: number): GiftAidSale[] {
  return [
    {
      id: 'sale-beanie',
      donorId: 'donor-patel',
      listingTitle: 'Carhartt beanie',
      shopId: activeShopId,
      shopName: 'Bristol',
      region: 'South West',
      soldAt: new Date(nowMs - 86400000).toISOString(),
      netProceedsGbp: 12,
      notified: false,
    },
    {
      id: 'sale-coat',
      donorId: 'donor-okonkwo',
      listingTitle: 'Wool coat',
      shopId: 'practice-leeds',
      shopName: 'Leeds',
      region: 'North',
      soldAt: new Date(nowMs - 3 * 86400000).toISOString(),
      netProceedsGbp: 18,
      notified: true,
    },
  ];
}

export function loadGiftAid(activeShopId: string, nowMs = Date.now()): { donors: GiftAidDonor[]; sales: GiftAidSale[] } {
  const stored = readJson<{ donors?: GiftAidDonor[]; sales?: GiftAidSale[] } | null>(GIFT_KEY, null);
  if (stored && Array.isArray(stored.donors) && Array.isArray(stored.sales)) {
    return { donors: stored.donors, sales: stored.sales };
  }
  const seeded = { donors: sampleDonors(activeShopId), sales: sampleSales(activeShopId, nowMs) };
  sessionStorage.setItem(GIFT_KEY, JSON.stringify(seeded));
  return seeded;
}

export function saveGiftAid(donors: GiftAidDonor[], sales: GiftAidSale[]): void {
  sessionStorage.setItem(GIFT_KEY, JSON.stringify({ donors, sales }));
}

export function loadRoster(activeShopId: string): PracticeRosterRow[] {
  const stored = readJson<PracticeRosterRow[] | null>(ROSTER_KEY, null);
  if (Array.isArray(stored) && stored.length > 0) return stored;
  const seeded: PracticeRosterRow[] = [
    { id: 'roster-amina', name: 'Amina Shah', email: 'amina@example.org', role: 'shop_manager', shopId: activeShopId, region: 'South West' },
    { id: 'roster-tom', name: 'Tom Reid', email: 'tom@example.org', role: 'volunteer', shopId: activeShopId, region: 'South West' },
    { id: 'roster-trustee', name: 'Helen Ward', email: 'helen@example.org', role: 'trustee_readonly', shopId: activeShopId, region: 'South West' },
  ];
  sessionStorage.setItem(ROSTER_KEY, JSON.stringify(seeded));
  return seeded;
}

export function saveRoster(rows: PracticeRosterRow[]): void {
  sessionStorage.setItem(ROSTER_KEY, JSON.stringify(rows));
}
