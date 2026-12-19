/**
 * HMRC Charities Online Gift Aid donations schedule columns.
 * Amount is the net donation (sale proceeds), not the 25% claim.
 * Marginn does not submit the claim. Staff paste this into HMRC's schedule.
 * Guidance: https://www.gov.uk/guidance/schedule-spreadsheet-to-claim-back-tax-on-gift-aid-donations
 */

import { canReadGiftAidDonor } from './rbac.ts';

export const HMRC_GIFT_AID_COLUMNS = [
  'Item',
  'Title',
  'First name',
  'Last name',
  'House name or number',
  'Postcode',
  'Aggregated donations',
  'Sponsored event',
  'Donation date',
  'Amount',
] as const;

export const GIFT_AID_RATE = 0.25;

export interface GiftAidDonor {
  id: string;
  title: string;
  firstName: string;
  lastName: string;
  house: string;
  postcode: string;
  shopId: string;
  shopName: string;
  region: string;
}

export interface GiftAidSale {
  id: string;
  donorId: string;
  listingTitle: string;
  shopId: string;
  shopName: string;
  region: string;
  soldAt: string;
  netProceedsGbp: number;
  notified: boolean;
}

/** Donors and sales this role may put on the HMRC schedule. */
export function giftAidForRole(
  role: string | null,
  scopeShopId: string | null,
  donors: readonly GiftAidDonor[],
  sales: readonly GiftAidSale[],
): { donors: GiftAidDonor[]; sales: GiftAidSale[] } {
  const visibleDonors = donors.filter((donor) => canReadGiftAidDonor(role, scopeShopId, donor.shopId));
  const ids = new Set(visibleDonors.map((donor) => donor.id));
  return {
    donors: visibleDonors,
    sales: sales.filter((sale) => ids.has(sale.donorId)),
  };
}

export function giftAidClaimValue(netProceedsGbp: number): number {
  if (!Number.isFinite(netProceedsGbp) || netProceedsGbp <= 0) return 0;
  return Math.round(netProceedsGbp * GIFT_AID_RATE * 100) / 100;
}

export interface HmrcRow {
  item: number;
  title: string;
  firstName: string;
  lastName: string;
  house: string;
  postcode: string;
  aggregated: string;
  sponsored: string;
  donationDate: string;
  amount: string;
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** DD/MM/YY as the Charities Online schedule asks. */
export function hmrcDate(iso: string): string | null {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  const day = String(parsed.getUTCDate()).padStart(2, '0');
  const month = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  const year = String(parsed.getUTCFullYear()).slice(-2);
  return `${day}/${month}/${year}`;
}

export function normalisePostcode(value: string): string | null {
  const compact = value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (compact === 'X') return 'X';
  if (compact.length < 5 || compact.length > 7) return null;
  return `${compact.slice(0, -3)} ${compact.slice(-3)}`;
}

export function buildHmrcRow(donor: GiftAidDonor, sale: GiftAidSale, item: number): { ok: true; row: HmrcRow } | { ok: false; error: string } {
  const title = donor.title.trim();
  if (title.length > 4) return { ok: false, error: `${donor.lastName}: title must be 4 characters or fewer.` };
  const firstName = donor.firstName.replace(/\s+/g, '');
  if (!firstName || firstName.length > 35) return { ok: false, error: `${donor.lastName}: first name must be 1–35 characters with no spaces.` };
  const lastName = donor.lastName.trim().replace(/-/g, ' ');
  if (!lastName || lastName.length > 35) return { ok: false, error: `${donor.lastName}: last name must be 1–35 characters.` };
  const house = donor.house.trim();
  if (!house || house.length > 40) return { ok: false, error: `${donor.lastName}: house name or number is required (40 characters max).` };
  const postcode = normalisePostcode(donor.postcode);
  if (!postcode) return { ok: false, error: `${donor.lastName}: postcode must be a UK postcode with a space, or X for a non-UK donor.` };
  const donationDate = hmrcDate(sale.soldAt);
  if (!donationDate) return { ok: false, error: `${donor.lastName}: donation date is missing.` };
  if (!Number.isFinite(sale.netProceedsGbp) || sale.netProceedsGbp <= 0) {
    return { ok: false, error: `${donor.lastName}: amount must be the net proceeds, above £0.` };
  }
  return {
    ok: true,
    row: {
      item,
      title,
      firstName,
      lastName,
      house,
      postcode,
      aggregated: '',
      sponsored: '',
      donationDate,
      amount: sale.netProceedsGbp.toFixed(2),
    },
  };
}

export function hmrcGiftAidCsv(donors: readonly GiftAidDonor[], sales: readonly GiftAidSale[]): { csv: string; rejected: string[]; claimGbp: number } {
  const lines = [HMRC_GIFT_AID_COLUMNS.join(',')];
  const rejected: string[] = [];
  let claimGbp = 0;
  let item = 1;
  for (const sale of sales) {
    const donor = donors.find((row) => row.id === sale.donorId);
    if (!donor) {
      rejected.push(`${sale.listingTitle}: no donor linked, so it was left out of the claim.`);
      continue;
    }
    const built = buildHmrcRow(donor, sale, item);
    if (!built.ok) {
      rejected.push(built.error);
      continue;
    }
    const row = built.row;
    lines.push([
      String(row.item),
      row.title,
      row.firstName,
      row.lastName,
      row.house,
      row.postcode,
      row.aggregated,
      row.sponsored,
      row.donationDate,
      row.amount,
    ].map(csvCell).join(','));
    claimGbp = Math.round((claimGbp + giftAidClaimValue(sale.netProceedsGbp)) * 100) / 100;
    item += 1;
  }
  return { csv: `${lines.join('\n')}\n`, rejected, claimGbp };
}
