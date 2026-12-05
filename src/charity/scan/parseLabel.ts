/**
 * Reads brand, size, and fibre from OCR text.
 * Brand hits come from a small lexicon, not from a marketplace.
 */

import type { ShopCategory } from '../pricingGuide';

export const BRAND_LEXICON = [
  'nike', 'adidas', 'puma', 'reebok', 'new balance', 'asics', 'converse',
  'levi', 'levis', "levi's", 'wrangler', 'diesel', 'gap', 'uniqlo', 'zara', 'h&m', 'hm',
  'marks and spencer', 'm&s', 'next', 'primark', 'tu ', 'george',
  'barbour', 'stone island', 'burberry', 'ralph lauren', 'the north face', 'patagonia',
  'carhartt', 'dr martens', 'drmartens', 'timberland', 'superdry', 'jack wills',
  'joules', 'seasalt', 'white stuff', 'hobbs', 'phase eight', 'cos', 'arket',
  'tommy hilfiger', 'calvin klein', 'lacoste', 'fred perry', 'ellesse', 'fila',
  'champion', 'carhartt wip', 'cp company', 'moncler', 'canada goose',
] as const;

const BRAND_DISPLAY: Record<string, string> = {
  levis: "Levi's",
  "levi's": "Levi's",
  levi: "Levi's",
  'h&m': 'H&M',
  hm: 'H&M',
  'm&s': 'M&S',
  'marks and spencer': 'M&S',
  'the north face': 'The North Face',
  'dr martens': 'Dr. Martens',
  drmartens: 'Dr. Martens',
  'cp company': 'C.P. Company',
};

export interface LabelRead {
  brand: string;
  brandConfidence: number;
  sizeLabel: string;
  sizeConfidence: number;
  material: string;
  materialConfidence: number;
  rawText: string;
}

export function parseLabelText(raw: string): LabelRead {
  const text = raw.replace(/\s+/g, ' ').trim();
  const lower = ` ${text.toLowerCase()} `;
  let brand = '';
  let brandConfidence = 0.15;
  for (const entry of BRAND_LEXICON) {
    const needle = entry.trim();
    if (needle.length < 2) continue;
    if (lower.includes(needle)) {
      brand = BRAND_DISPLAY[needle] ?? titleCase(needle);
      brandConfidence = 0.82;
      break;
    }
  }

  const size = matchSize(text);
  const material = matchMaterial(text);

  return {
    brand,
    brandConfidence: brand ? brandConfidence : 0.2,
    sizeLabel: size,
    sizeConfidence: size ? 0.8 : 0.15,
    material,
    materialConfidence: material ? 0.78 : 0.15,
    rawText: text,
  };
}

export function categoryFromWords(text: string): { category: ShopCategory | null; confidence: number } {
  const lower = text.toLowerCase();
  const rules: Array<[RegExp, ShopCategory]> = [
    [/trainer|sneaker/, 'trainers'],
    [/shoe|boot/, 'shoes'],
    [/hoodie|sweatshirt/, 'hoodie'],
    [/jumper|sweater|cardigan|knit/, 'knitwear'],
    [/coat|parka/, 'coat'],
    [/jacket|blazer|gilet/, 'jacket'],
    [/jean|denim/, 'jeans'],
    [/trouser|chino/, 'trousers'],
    [/dress/, 'dress'],
    [/skirt/, 'skirt'],
    [/t-?shirt|tee\b/, 'tshirt'],
    [/shirt|blouse/, 'shirt'],
    [/bag|handbag/, 'bag'],
  ];
  for (const [pattern, category] of rules) {
    if (pattern.test(lower)) return { category, confidence: 0.7 };
  }
  return { category: null, confidence: 0.1 };
}

function matchSize(text: string): string {
  const uk = text.match(/\bUK\s*(\d{1,2})\b/i);
  if (uk) return `UK ${uk[1]}`;
  const eu = text.match(/\bEU\s*(\d{2})\b/i);
  if (eu) return `EU ${eu[1]}`;
  const waist = text.match(/\b(\d{2})\s*[xX/]\s*(\d{2})\b/);
  if (waist) return `${waist[1]}x${waist[2]}`;
  const letter = text.match(/\b(XXXL|XXL|XL|XS|S|M|L)\b/);
  if (letter && /size|uk|eu|waist/i.test(text)) return letter[1];
  if (letter && text.length < 80) return letter[1];
  return '';
}

function matchMaterial(text: string): string {
  const pct = text.match(/(\d{1,3})\s*%\s*([a-zA-Z][a-zA-Z ]{2,20})/);
  if (pct) return `${pct[1]}% ${pct[2].trim()}`;
  const fibre = text.match(/\b(cotton|polyester|wool|linen|silk|viscose|elastane|nylon|leather|denim)\b/i);
  return fibre ? fibre[1] : '';
}

function titleCase(value: string): string {
  return value.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}
