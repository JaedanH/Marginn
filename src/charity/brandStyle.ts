import { BRAND_LEXICON } from './scan/parseLabel.ts';

const DISPLAY: Record<string, string> = {
  levis: "Levi's",
  "levi's": "Levi's",
  levi: "Levi's",
};

function compact(value: string): string {
  return value.trim().toLowerCase().replace(/['’]/g, '');
}

export function lexiconBrand(value: string): string | null {
  const key = compact(value);
  if (!key) return null;
  for (const entry of BRAND_LEXICON) {
    if (compact(entry) === key) {
      return DISPLAY[entry.trim()] ?? entry.replace(/\b\w/g, (letter) => letter.toUpperCase());
    }
  }
  return DISPLAY[key] ?? null;
}

/** A typed brand must stay in brand. If it landed in style, move it back. */
export function resolveBrandAndStyle(brand: string, style: string): { brand: string; style: string } {
  const nextBrand = brand.trim();
  const nextStyle = style.trim();
  if (nextBrand) return { brand: nextBrand, style: nextStyle };
  const fromStyle = lexiconBrand(nextStyle);
  if (fromStyle) return { brand: fromStyle, style: '' };
  return { brand: nextBrand, style: nextStyle };
}
