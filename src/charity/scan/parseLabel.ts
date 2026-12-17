/**
 * Reads brand, size, and fibre from OCR text.
 * Brand hits come from a small lexicon, not from a marketplace.
 */

import type { ShopCategory } from '../pricingGuide';
import { productLineFromText } from '../../../supabase/functions/_shared/brandSearchQuery.ts';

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

/** A brand is filled in only at or above this score. Below it the field stays blank. */
export const BRAND_ACCEPT_CONFIDENCE = 0.85;

/** These names are also ordinary words. */
const AMBIGUOUS_BRANDS = new Set(['gap', 'next', 'cos', 'tu', 'george']);
/** If one of these follows an ambiguous brand, it is a sentence, not a label. */
const ENGLISH_AFTER = new Set(['day', 'between', 'to', 'the', 'time', 'week', 'door', 'step']);

export interface LabelRead {
  brand: string;
  brandConfidence: number;
  /** Best lexicon hit even when it is too weak to fill the brand in. */
  brandGuess: string;
  brandGuessConfidence: number;
  productLine: string;
  sizeLabel: string;
  sizeConfidence: number;
  material: string;
  materialConfidence: number;
  rawText: string;
}

export function labelTokens(raw: string): string[] {
  const prepared = raw
    .toLowerCase()
    .replace(/h\s*&\s*m/g, ' h&m ')
    .replace(/m\s*&\s*s/g, ' m&s ');
  return prepared.split(/[^a-z0-9&']+/).filter((token) => token.length > 0 && token !== 'and');
}

function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const dp: number[] = Array.from({ length: cols }, (_, index) => index);
  for (let i = 1; i < rows; i += 1) {
    let previous = dp[0];
    dp[0] = i;
    for (let j = 1; j < cols; j += 1) {
      const saved = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, previous + cost);
      previous = saved;
    }
  }
  return dp[cols - 1];
}

function hasExactSequence(tokens: string[], brandTokens: string[]): boolean {
  for (let start = 0; start <= tokens.length - brandTokens.length; start += 1) {
    if (brandTokens.every((token, offset) => tokens[start + offset] === token)) return true;
  }
  return false;
}

/**
 * Exact token sequence, or one-character difference on a single token of 6+ letters.
 * A hit inside a longer word (viscose → cos, nikesize → nike) does not count.
 * Confidence is 0 when the brand is not filled in.
 */
export function scoreBrand(raw: string): { brand: string; confidence: number } {
  const tokens = labelTokens(raw);
  let bestBrand = '';
  let best = 0;
  for (const entry of BRAND_LEXICON) {
    const brandTokens = labelTokens(entry);
    if (brandTokens.length === 0) continue;
    const display = BRAND_DISPLAY[entry.trim()] ?? titleCase(brandTokens.join(' '));
    if (hasExactSequence(tokens, brandTokens)) {
      const ambiguous = brandTokens.length === 1 && AMBIGUOUS_BRANDS.has(brandTokens[0]);
      let confidence = 0.93;
      if (ambiguous) {
        const index = tokens.indexOf(brandTokens[0]);
        const following = tokens[index + 1] ?? '';
        confidence = index === 0 && !ENGLISH_AFTER.has(following) ? 0.9 : 0;
      }
      if (confidence > best) {
        best = confidence;
        bestBrand = display;
      }
      continue;
    }
    if (brandTokens.length === 1 && brandTokens[0].length >= 6) {
      const target = brandTokens[0];
      for (const token of tokens) {
        if (Math.abs(token.length - target.length) > 1) continue;
        if (editDistance(token, target) !== 1) continue;
        if (0.86 > best) {
          best = 0.86;
          bestBrand = display;
        }
      }
    }
  }
  return { brand: bestBrand, confidence: best };
}

/** A brand is returned only at or above BRAND_ACCEPT_CONFIDENCE. Weaker hits stay a guess. */
export function matchBrand(raw: string): { brand: string; confidence: number } {
  const found = scoreBrand(raw);
  if (found.confidence < BRAND_ACCEPT_CONFIDENCE) return { brand: '', confidence: 0 };
  return found;
}

export function parseLabelText(raw: string): LabelRead {
  const text = raw.replace(/\s+/g, ' ').trim();
  const guess = scoreBrand(text);
  const matched = guess.confidence >= BRAND_ACCEPT_CONFIDENCE ? guess : { brand: '', confidence: 0 };
  const size = matchSize(text);
  const material = matchMaterial(text);

  return {
    brand: matched.brand,
    brandConfidence: matched.confidence,
    brandGuess: guess.brand,
    brandGuessConfidence: guess.confidence,
    productLine: productLineFromText(text),
    sizeLabel: size,
    sizeConfidence: size ? 0.8 : 0,
    material,
    materialConfidence: material ? 0.78 : 0,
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
