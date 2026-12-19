import { colourFromText, slotForCategory, styleTokens, type OutfitSlot } from './slots.ts';
import type { OutfitPiece } from './types.ts';

export interface Suggestion {
  piece: OutfitPiece;
  slot: OutfitSlot;
  score: number;
  reason: string;
}

function filledSlots(outfit: Partial<Record<OutfitSlot, OutfitPiece>>): OutfitSlot[] {
  return (Object.keys(outfit) as OutfitSlot[]).filter((slot) => outfit[slot]);
}

function outfitSizes(outfit: Partial<Record<OutfitSlot, OutfitPiece>>): string[] {
  return filledSlots(outfit)
    .map((slot) => outfit[slot]?.sizeLabel.trim().toLowerCase() ?? '')
    .filter(Boolean);
}

function outfitColours(outfit: Partial<Record<OutfitSlot, OutfitPiece>>): string[] {
  return filledSlots(outfit)
    .map((slot) => outfit[slot]?.colour ?? colourFromText(outfit[slot]?.title, outfit[slot]?.style, outfit[slot]?.brand))
    .filter((value): value is string => Boolean(value));
}

function outfitStyles(outfit: Partial<Record<OutfitSlot, OutfitPiece>>): Set<string> {
  const tokens = new Set<string>();
  for (const slot of filledSlots(outfit)) {
    const piece = outfit[slot];
    if (!piece) continue;
    for (const token of styleTokens(piece.title, piece.style, piece.brand, piece.category)) tokens.add(token);
  }
  return tokens;
}

const NEUTRALS = new Set(['black', 'white', 'navy', 'grey', 'beige', 'cream', 'tan', 'khaki', 'denim', 'brown']);

/**
 * Complementary pieces from stock already on the rail or in shop listings.
 * Scores category slot, size, colour, and style tags. No paid API.
 */
export function suggestComplementary(
  stock: readonly OutfitPiece[],
  outfit: Partial<Record<OutfitSlot, OutfitPiece>>,
  limit = 6,
): Suggestion[] {
  const taken = new Set(filledSlots(outfit).map((slot) => outfit[slot]?.id).filter(Boolean));
  const openPreferred = (['top', 'bottom', 'shoes', 'outerwear', 'accessory'] as OutfitSlot[])
    .filter((slot) => !outfit[slot]);
  const sizes = outfitSizes(outfit);
  const colours = outfitColours(outfit);
  const styles = outfitStyles(outfit);

  const ranked: Suggestion[] = [];
  for (const piece of stock) {
    if (taken.has(piece.id) || piece.reserved) continue;
    const slot = piece.slot ?? slotForCategory(piece.category);
    if (!slot) continue;
    if (outfit[slot]) continue;

    let score = 10;
    const reasons: string[] = [`fills ${slot}`];

    if (openPreferred[0] === slot) score += 4;

    const size = piece.sizeLabel.trim().toLowerCase();
    if (size && sizes.includes(size)) {
      score += 6;
      reasons.push('same size');
    }

    const colour = piece.colour ?? colourFromText(piece.title, piece.style, piece.brand);
    if (colour && colours.includes(colour)) {
      score += 5;
      reasons.push('same colour');
    } else if (colour && (NEUTRALS.has(colour) || colours.some((entry) => NEUTRALS.has(entry)))) {
      score += 3;
      reasons.push('neutral colour');
    }

    const shared = styleTokens(piece.title, piece.style, piece.brand, piece.category).filter((token) => styles.has(token));
    if (shared.length > 0) {
      score += Math.min(6, shared.length * 2);
      reasons.push('shared style');
    }

    ranked.push({ piece, slot, score, reason: reasons.join(', ') });
  }

  return ranked
    .sort((a, b) => b.score - a.score || a.piece.priceGbp - b.piece.priceGbp)
    .slice(0, limit);
}
