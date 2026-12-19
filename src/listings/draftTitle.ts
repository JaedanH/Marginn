import { CATEGORY_LABELS, type ShopCategory } from '../charity/pricingGuide.ts';

function looksLikeFilename(value: string): boolean {
  return /\.(jpe?g|png|webp|gif|heic)$/i.test(value) || /^img[_-]?\d+/i.test(value) || /^sample[\s_-]/i.test(value);
}

export function scannedDraftTitle(input: {
  title?: string | null;
  brand?: string | null;
  category?: string | null;
  productLine?: string | null;
}): string {
  const brand = (input.brand ?? '').trim();
  const categoryKey = (input.category ?? '').trim();
  const category = categoryKey && categoryKey in CATEGORY_LABELS
    ? CATEGORY_LABELS[categoryKey as ShopCategory]
    : categoryKey;
  const productLine = (input.productLine ?? '').trim();
  const scanned = [brand, productLine, category].filter(Boolean).join(' ').trim();
  if (scanned.length >= 2) return scanned.slice(0, 80);

  const title = (input.title ?? '').trim();
  if (title.length >= 2 && !looksLikeFilename(title)) return title.slice(0, 80);
  return 'Shop item';
}
