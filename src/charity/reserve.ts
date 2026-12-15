import { loadPractice, updatePractice, type PracticeReservation } from './practiceStore';
import {
  markCollected,
  markPulled,
  markWalkInSale,
  placeReservation,
  tillDecision,
  RESERVATION_STATUS_LABEL,
  TEST_MODE_DEPOSIT_LABEL,
  type ReserveRules,
  type TillDecision,
} from './reserveRules';

export interface Hold {
  id: string;
  itemId: string;
  depositGbp: number;
  depositPercent: number;
  balanceDueGbp: number;
  collectionCode: string;
  reservedUntil: string | null;
  status: PracticeReservation['status'];
  payment: 'not_charged';
  depositOutcome: PracticeReservation['depositOutcome'];
  message: string;
}

function code(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function toHold(row: PracticeReservation): Hold {
  const when = row.reservedUntil ? row.reservedUntil.slice(0, 16).replace('T', ' ') + ' UTC' : 'not started';
  const queued = row.status === 'queued'
    ? 'Queued until a held item is collected, sold in store, or the grace window ends.'
    : '';
  return {
    id: row.id,
    itemId: row.itemId,
    depositGbp: row.depositGbp,
    depositPercent: row.depositPercent,
    balanceDueGbp: row.balanceDueGbp,
    collectionCode: row.collectionCode,
    reservedUntil: row.reservedUntil,
    status: row.status,
    payment: 'not_charged',
    depositOutcome: row.depositOutcome,
    message: [
      RESERVATION_STATUS_LABEL[row.status],
      `Hold deposit £${row.depositGbp.toFixed(2)}.`,
      `Full balance due at collection £${row.balanceDueGbp.toFixed(2)}. The deposit is not a part payment.`,
      TEST_MODE_DEPOSIT_LABEL,
      row.reservedUntil ? `Until ${when}.` : '',
      queued,
    ].filter(Boolean).join(' '),
  };
}

function rulesFor(shopId: string): ReserveRules {
  const shop = loadPractice().shops.find((row) => row.id === shopId);
  return {
    holdDepositPercent: shop?.holdDepositPercent ?? null,
    graceWindowHours: shop?.graceWindowHours ?? null,
    maxConcurrentReserves: shop?.maxConcurrentReserves ?? null,
  };
}

/** Practice holds are stored on this browser. No card is charged. */
export function reservePracticeItem(itemId: string): Hold {
  const state = loadPractice();
  const item = state.items.find((row) => row.id === itemId);
  const shop = state.shops.find((row) => row.id === item?.shopId) ?? state.shops[0];
  if (!item || !shop || item.suggestedPriceGbp == null) {
    throw new Error('That item is not on the practice rail.');
  }
  const placed = placeReservation({
    itemId,
    shopId: shop.id,
    railPriceGbp: item.suggestedPriceGbp,
    rules: rulesFor(shop.id),
    existing: state.reservations,
    now: Date.now(),
    id: crypto.randomUUID(),
    collectionCode: code(),
  });
  updatePractice((next) => {
    next.reservations = placed.reservations;
  });
  return toHold(placed.created);
}

export function practiceHolds(): PracticeReservation[] {
  return loadPractice().reservations.filter((hold) =>
    hold.status === 'reserved_grace' || hold.status === 'queued' || hold.status === 'sold_online_deposit_retained',
  );
}

export function collectPracticeHold(id: string, enteredCode: string): void {
  updatePractice((state) => {
    state.reservations = markCollected(state.reservations, id, enteredCode);
    const hold = state.reservations.find((row) => row.id === id);
    const item = state.items.find((row) => row.id === hold?.itemId);
    if (item && hold?.status === 'collected') item.soldAt = new Date().toISOString();
  });
}

export function pullPracticeHold(id: string): void {
  updatePractice((state) => {
    state.reservations = markPulled(state.reservations, id, Date.now());
  });
}

export function walkInPracticeSale(itemId: string): void {
  updatePractice((state) => {
    state.reservations = markWalkInSale(state.reservations, itemId, Date.now());
    const item = state.items.find((row) => row.id === itemId);
    if (item) item.soldAt = new Date().toISOString();
  });
}

export function tillCheckPractice(code: string): TillDecision & { itemLabel: string; itemId: string | null } {
  const state = loadPractice();
  const needle = code.trim().toLowerCase();
  const item = state.items.find((row) =>
    row.id.toLowerCase() === needle
    || (needle.length >= 8 && row.id.toLowerCase().startsWith(needle))
    || (row.barcode ?? '').toLowerCase() === needle,
  );
  if (!item) {
    return {
      block: false,
      walkIn: false,
      status: null,
      title: 'Item not in this bag',
      detail: 'No priced item matches that till id or barcode.',
      itemLabel: code.trim(),
      itemId: null,
    };
  }
  const decision = tillDecision(state.reservations, item.id, Date.now());
  return {
    ...decision,
    itemId: item.id,
    itemLabel: [item.brand, item.category].filter(Boolean).join(' · ') || item.id,
  };
}

export { RESERVATION_STATUS_LABEL, TEST_MODE_DEPOSIT_LABEL };
