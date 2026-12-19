/** Outfit slots and category mapping from existing scan / listing categories. */

export const OUTFIT_SLOTS = ['top', 'bottom', 'shoes', 'outerwear', 'accessory'] as const;
export type OutfitSlot = (typeof OUTFIT_SLOTS)[number];

export const SLOT_LABEL: Record<OutfitSlot, string> = {
  top: 'Top',
  bottom: 'Bottom',
  shoes: 'Shoes',
  outerwear: 'Outerwear',
  accessory: 'Accessory',
};

const TOP = new Set([
  'tshirt', 't-shirt', 'shirt', 'shirt or blouse', 'knitwear', 'hoodie', 'dress', 'blouse', 'top',
]);
const BOTTOM = new Set(['jeans', 'trousers', 'skirt', 'shorts', 'bottom']);
const SHOES = new Set(['trainers', 'shoes', 'boots', 'trainer']);
const OUTERWEAR = new Set(['jacket', 'coat', 'outerwear']);
const ACCESSORY = new Set(['bag', 'accessory', 'hat', 'beanie', 'scarf', 'belt']);

export function slotForCategory(category: string): OutfitSlot | null {
  const key = category.trim().toLowerCase();
  if (!key) return null;
  if (TOP.has(key) || key.includes('shirt') || key.includes('hoodie') || key.includes('knit') || key.includes('dress')) {
    return 'top';
  }
  if (BOTTOM.has(key) || key.includes('jean') || key.includes('trouser') || key.includes('skirt')) return 'bottom';
  if (SHOES.has(key) || key.includes('trainer') || key.includes('shoe') || key.includes('boot')) return 'shoes';
  if (OUTERWEAR.has(key) || key.includes('jacket') || key.includes('coat')) return 'outerwear';
  if (ACCESSORY.has(key) || key.includes('bag') || key.includes('beanie') || key.includes('hat')) return 'accessory';
  return null;
}

export const COLOUR_WORDS = [
  'black', 'white', 'navy', 'blue', 'green', 'olive', 'red', 'pink', 'brown', 'tan', 'beige',
  'grey', 'gray', 'cream', 'burgundy', 'yellow', 'orange', 'purple', 'khaki', 'denim',
] as const;

export function colourFromText(...parts: Array<string | null | undefined>): string | null {
  const hay = parts.filter(Boolean).join(' ').toLowerCase();
  for (const colour of COLOUR_WORDS) {
    if (new RegExp(`\\b${colour}\\b`).test(hay)) return colour === 'gray' ? 'grey' : colour;
  }
  return null;
}

export function styleTokens(...parts: Array<string | null | undefined>): string[] {
  return parts
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !COLOUR_WORDS.includes(token as (typeof COLOUR_WORDS)[number]));
}
