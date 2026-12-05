import { giftAidClaimGbp } from './pricingGuide';

export interface CsvPricedItem {
  createdAt: string;
  shop: string;
  category: string;
  brand: string;
  style: string;
  condition: string;
  railPriceGbp: number | null;
  lowGbp: number | null;
  highGbp: number | null;
  sendOnline: boolean;
  onlineValueGbp: number | null;
  giftAid: boolean;
  donorReference: string;
  priceSource: string;
  identificationSource: string;
}

const HEADERS = [
  'priced_at',
  'shop',
  'category',
  'brand',
  'style',
  'condition',
  'rail_price_gbp',
  'rail_low_gbp',
  'rail_high_gbp',
  'send_online',
  'online_value_gbp',
  'gift_aid',
  'donor_reference',
  'gift_aid_claim_gbp_if_eligible',
  'price_source',
  'identification_source',
] as const;

function cell(value: string | number | boolean | null): string {
  if (value == null) return '';
  const text = String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Till-friendly CSV. rail_price_gbp is the figure to put on the ticket. Online value is a separate column and is blank when no live sold price exists. */
export function pricedItemsToCsv(rows: CsvPricedItem[]): string {
  const lines = [HEADERS.join(',')];
  for (const row of rows) {
    const claim = row.giftAid ? giftAidClaimGbp(row.railPriceGbp) : null;
    lines.push(
      [
        cell(row.createdAt),
        cell(row.shop),
        cell(row.category),
        cell(row.brand),
        cell(row.style),
        cell(row.condition),
        cell(row.railPriceGbp),
        cell(row.lowGbp),
        cell(row.highGbp),
        cell(row.sendOnline ? 'yes' : 'no'),
        cell(row.onlineValueGbp),
        cell(row.giftAid ? 'yes' : 'no'),
        cell(row.donorReference),
        cell(claim),
        cell(row.priceSource),
        cell(row.identificationSource),
      ].join(','),
    );
  }
  return lines.join('\n');
}

export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
