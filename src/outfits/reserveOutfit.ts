import {
  placeReservation,
  type ReservationRecord,
  type ReserveRules,
} from '../charity/reserveRules.ts';
import type { OutfitPiece } from './types.ts';

export interface OutfitReserveItem {
  piece: OutfitPiece;
  rules: ReserveRules;
}

export interface OutfitHold {
  itemId: string;
  shopId: string;
  shopName: string;
  collectionCode: string;
  status: ReservationRecord['status'];
  depositGbp: number;
  balanceDueGbp: number;
  reservedUntil: string | null;
}

export interface ReserveOutfitResult {
  reservations: ReservationRecord[];
  holds: OutfitHold[];
}

function codeAt(index: number, now: number): string {
  return String(100000 + ((now + index * 97) % 900000));
}

/**
 * Reserve every piece. Uses the existing per-shop reserve rules.
 * All-or-nothing: if any shop has not configured rules, or a piece is missing, nothing is reserved.
 */
export function reserveOutfitItems(input: {
  items: OutfitReserveItem[];
  existing: ReservationRecord[];
  now: number;
  idFor: (itemId: string, index: number) => string;
}): ReserveOutfitResult {
  if (input.items.length === 0) throw new Error('Add at least one piece before reserving.');

  for (const item of input.items) {
    if (item.piece.reserved) throw new Error(`${item.piece.title} is already reserved.`);
    if (!Number.isFinite(item.piece.priceGbp) || item.piece.priceGbp <= 0) {
      throw new Error(`${item.piece.title} has no reserve price.`);
    }
  }

  let reservations = input.existing.map((row) => ({ ...row }));
  const holds: OutfitHold[] = [];

  input.items.forEach((item, index) => {
    const placed = placeReservation({
      itemId: item.piece.id,
      shopId: item.piece.shopId,
      railPriceGbp: item.piece.priceGbp,
      rules: item.rules,
      existing: reservations,
      now: input.now,
      id: input.idFor(item.piece.id, index),
      collectionCode: codeAt(index, input.now),
    });
    reservations = placed.reservations;
    holds.push({
      itemId: item.piece.id,
      shopId: item.piece.shopId,
      shopName: item.piece.shopName,
      collectionCode: placed.created.collectionCode,
      status: placed.created.status,
      depositGbp: placed.created.depositGbp,
      balanceDueGbp: placed.created.balanceDueGbp,
      reservedUntil: placed.created.reservedUntil,
    });
  });

  return { reservations, holds };
}
