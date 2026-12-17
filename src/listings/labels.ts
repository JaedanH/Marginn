import QRCode from 'qrcode';
import { code128Svg } from './code128.ts';
import type { WorkflowListing } from './workflow.ts';

export interface LabelModel {
  sku: string;
  title: string;
  priceLabel: string;
  shopCode: string;
  giftAid: boolean;
  barcodeSvg: string;
  qrSvg: string;
}

export function listingSku(listing: Pick<WorkflowListing, 'id' | 'tracking'>): string {
  const sku = listing.tracking.sku.trim();
  if (sku) return sku;
  const compact = listing.id.replace(/[^A-Za-z0-9]/g, '').slice(0, 10).toUpperCase();
  return `MG-${compact || 'ITEM'}`;
}

export function qrSvg(text: string): string {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const cell = 4;
  const quiet = 4;
  const span = (size + quiet * 2) * cell;
  let rects = '';
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (!qr.modules.get(row, col)) continue;
      const x = (col + quiet) * cell;
      const y = (row + quiet) * cell;
      rects += `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="#122b1e"/>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${span} ${span}" width="${span}" height="${span}" role="img" aria-label="QR ${escapeXml(text)}">${rects}</svg>`;
}

export function labelModel(listing: WorkflowListing): LabelModel {
  const sku = listingSku(listing);
  const price = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(listing.priceGbp);
  return {
    sku,
    title: listing.title,
    priceLabel: price,
    shopCode: listing.tracking.shopCode || 'Shop',
    giftAid: listing.tracking.giftAidEligible,
    barcodeSvg: code128Svg(sku, { module: 2, height: 42 }),
    qrSvg: qrSvg(sku),
  };
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
