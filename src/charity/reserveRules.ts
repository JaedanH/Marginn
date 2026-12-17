/**
 * Per-shop reserve-and-collect rules.
 * Nothing here is a preset: a shop with nulls has not chosen its own settings.
 * The hold deposit is not a part payment. No card is charged in this build.
 */

export type ReservationStatus =
  | 'queued'
  | 'reserved_grace'
  | 'sold_online_deposit_retained'
  | 'collected'
  | 'sold_in_store'
  | 'released';

export type DepositOutcome = 'none' | 'retained_test' | 'refunded_test';

export interface ReserveRules {
  holdDepositPercent: number | null;
  graceWindowHours: number | null;
  maxConcurrentReserves: number | null;
}

export interface ReservationRecord {
  id: string;
  itemId: string;
  shopId: string;
  railPriceGbp: number;
  depositGbp: number;
  depositPercent: number;
  balanceDueGbp: number;
  collectionCode: string;
  reservedUntil: string | null;
  status: ReservationStatus;
  payment: 'not_charged';
  depositOutcome: DepositOutcome;
  pulledAt: string | null;
  createdAt: string;
}

export const RESERVATION_STATUS_LABEL: Record<ReservationStatus, string> = {
  queued: 'Queued',
  reserved_grace: 'reserved — grace window',
  sold_online_deposit_retained: 'sold online — deposit retained',
  collected: 'Collected',
  sold_in_store: 'Sold in store',
  released: 'Released',
};

export const TEST_MODE_DEPOSIT_LABEL =
  'Stripe test mode. No card is charged. deposit_status stays not_charged.';

export function rulesConfigured(rules: ReserveRules): boolean {
  return (
    typeof rules.holdDepositPercent === 'number'
    && Number.isFinite(rules.holdDepositPercent)
    && typeof rules.graceWindowHours === 'number'
    && Number.isFinite(rules.graceWindowHours)
    && typeof rules.maxConcurrentReserves === 'number'
    && Number.isFinite(rules.maxConcurrentReserves)
  );
}

export function validateReserveRules(rules: ReserveRules): string | null {
  if (!rulesConfigured(rules)) {
    return 'Set the deposit percentage, the grace window, and the cap. Each can be 0. There is no preset.';
  }
  const percent = rules.holdDepositPercent ?? 0;
  const hours = rules.graceWindowHours ?? 0;
  const cap = rules.maxConcurrentReserves ?? 0;
  if (percent < 0 || percent > 100) return 'Deposit percentage must be from 0 to 100.';
  if (!Number.isInteger(hours) || hours < 0 || hours > 168) return 'Grace window must be whole hours from 0 to 168.';
  if (!Number.isInteger(cap) || cap < 0 || cap > 500) return 'Cap must be a whole number from 0 to 500.';
  return null;
}

/** Standalone hold deposit. Zero when the shop set no deposit. Not subtracted from the rail price. */
export function holdDepositGbp(railPriceGbp: number, percent: number): number {
  if (!Number.isFinite(railPriceGbp) || railPriceGbp <= 0 || percent <= 0) return 0;
  return Math.round(railPriceGbp * percent) / 100;
}

/** Full balance due at collection. The hold deposit is not a part payment. */
export function balanceDueGbp(railPriceGbp: number): number {
  if (!Number.isFinite(railPriceGbp) || railPriceGbp <= 0) return 0;
  return Math.round(railPriceGbp * 100) / 100;
}

export function isOpenGrace(row: Pick<ReservationRecord, 'status' | 'reservedUntil'>, now: number): boolean {
  if (row.status !== 'reserved_grace' || !row.reservedUntil) return false;
  const until = Date.parse(row.reservedUntil);
  return Number.isFinite(until) && until > now;
}

export function countsTowardCap(row: Pick<ReservationRecord, 'status' | 'reservedUntil'>, now: number): boolean {
  return isOpenGrace(row, now);
}

function expireOne<T extends ReservationRecord>(row: T, now: number): T {
  if (!isOpenGrace(row, now) && row.status === 'reserved_grace' && row.reservedUntil && Date.parse(row.reservedUntil) <= now) {
    return {
      ...row,
      status: 'sold_online_deposit_retained',
      depositOutcome: row.depositGbp > 0 ? 'retained_test' : 'none',
      payment: 'not_charged',
    };
  }
  return row;
}

function promoteShop<T extends ReservationRecord>(rows: T[], rules: ReserveRules, shopId: string, now: number): T[] {
  if (!rulesConfigured(rules)) return rows;
  const hours = rules.graceWindowHours ?? 0;
  const cap = rules.maxConcurrentReserves ?? 0;
  if (hours <= 0 || cap <= 0) return rows;
  const next = rows.map((row) => ({ ...row }));
  const queued = next
    .filter((row) => row.shopId === shopId && row.status === 'queued')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const row of queued) {
    const open = next.filter((item) => item.shopId === shopId && countsTowardCap(item, now)).length;
    if (open >= cap) break;
    row.status = 'reserved_grace';
    row.reservedUntil = new Date(now + hours * 3_600_000).toISOString();
    row.payment = 'not_charged';
  }
  return next;
}

export function settleReservations<T extends ReservationRecord>(
  rows: T[],
  rulesForShop: (shopId: string) => ReserveRules,
  now: number,
): { reservations: T[]; changed: boolean } {
  let next = rows.map((row) => expireOne(row, now));
  const shopIds = [...new Set(next.map((row) => row.shopId).filter(Boolean))];
  for (const shopId of shopIds) {
    next = promoteShop(next, rulesForShop(shopId), shopId, now);
  }
  next = next.map((row) => expireOne(row, now));
  const changed = next.some((row, index) => row.status !== rows[index]?.status || row.reservedUntil !== rows[index]?.reservedUntil);
  return { reservations: next, changed };
}

export interface PlaceReserveInput {
  itemId: string;
  shopId: string;
  railPriceGbp: number;
  rules: ReserveRules;
  existing: ReservationRecord[];
  now: number;
  id: string;
  collectionCode: string;
}

export interface PlaceReserveResult {
  reservations: ReservationRecord[];
  created: ReservationRecord;
}

export function placeReservation(input: PlaceReserveInput): PlaceReserveResult {
  const invalid = validateReserveRules(input.rules);
  if (invalid) throw new Error(invalid);
  const settled = settleReservations(input.existing, () => input.rules, input.now).reservations;
  const current = settled.find((row) => row.itemId === input.itemId && (
    isOpenGrace(row, input.now) || row.status === 'queued' || row.status === 'sold_online_deposit_retained'
  ));
  if (current) {
    return { reservations: settled, created: current };
  }
  const percent = input.rules.holdDepositPercent ?? 0;
  const hours = input.rules.graceWindowHours ?? 0;
  const cap = input.rules.maxConcurrentReserves ?? 0;
  const deposit = holdDepositGbp(input.railPriceGbp, percent);
  const base: ReservationRecord = {
    id: input.id,
    itemId: input.itemId,
    shopId: input.shopId,
    railPriceGbp: input.railPriceGbp,
    depositGbp: deposit,
    depositPercent: percent,
    balanceDueGbp: balanceDueGbp(input.railPriceGbp),
    collectionCode: input.collectionCode,
    reservedUntil: null,
    status: 'queued',
    payment: 'not_charged',
    depositOutcome: 'none',
    pulledAt: null,
    createdAt: new Date(input.now).toISOString(),
  };
  const open = settled.filter((row) => row.shopId === input.shopId && countsTowardCap(row, input.now)).length;
  if (hours === 0) {
    base.status = 'sold_online_deposit_retained';
    base.reservedUntil = new Date(input.now).toISOString();
    base.depositOutcome = deposit > 0 ? 'retained_test' : 'none';
  } else if (cap === 0 || open >= cap) {
    base.status = 'queued';
  } else {
    base.status = 'reserved_grace';
    base.reservedUntil = new Date(input.now + hours * 3_600_000).toISOString();
  }
  return { reservations: [...settled, base], created: base };
}

export function markCollected(rows: ReservationRecord[], id: string, code: string): ReservationRecord[] {
  const row = rows.find((item) => item.id === id);
  if (!row) throw new Error('Reservation not found');
  if (row.collectionCode !== code.trim()) throw new Error('Collection code does not match');
  if (row.status !== 'reserved_grace' && row.status !== 'sold_online_deposit_retained') {
    throw new Error('This hold cannot be collected');
  }
  return rows.map((item) => item.id === id ? { ...item, status: 'collected' as const, payment: 'not_charged' as const } : item);
}

export function markPulled(rows: ReservationRecord[], id: string, now: number): ReservationRecord[] {
  return rows.map((item) => item.id === id && item.status === 'reserved_grace'
    ? { ...item, pulledAt: new Date(now).toISOString() }
    : item);
}

/** Walk-in during the grace window. The hold deposit is marked refunded. No card moves. */
export function markWalkInSale(rows: ReservationRecord[], itemId: string, now: number): ReservationRecord[] {
  const row = rows.find((item) => item.itemId === itemId && isOpenGrace(item, now));
  if (!row) throw new Error('There is no grace-window hold to sell in store');
  return rows.map((item) => item.id === row.id
    ? {
      ...item,
      status: 'sold_in_store' as const,
      depositOutcome: item.depositGbp > 0 ? 'refunded_test' as const : 'none' as const,
      payment: 'not_charged' as const,
    }
    : item);
}

export interface TillDecision {
  block: boolean;
  walkIn: boolean;
  status: ReservationStatus | null;
  title: string;
  detail: string;
}

export function tillDecision(rows: ReservationRecord[], itemId: string, now: number): TillDecision {
  const mine = rows.filter((row) => row.itemId === itemId);
  const blocked = mine.find((row) => row.status === 'sold_online_deposit_retained' || row.status === 'collected' || row.status === 'sold_in_store');
  if (blocked?.status === 'sold_online_deposit_retained') {
    return {
      block: true,
      walkIn: false,
      status: blocked.status,
      title: 'Do not sell this in the shop',
      detail: 'sold online — deposit retained. The grace window ended without collection. Scanning this at the till blocks an in-store sale. No card was charged.',
    };
  }
  if (blocked) {
    return {
      block: true,
      walkIn: false,
      status: blocked.status,
      title: 'Do not sell this in the shop',
      detail: `${RESERVATION_STATUS_LABEL[blocked.status]}. This item is already completed.`,
    };
  }
  const grace = mine.find((row) => isOpenGrace(row, now));
  if (grace) {
    return {
      block: false,
      walkIn: true,
      status: 'reserved_grace',
      title: 'reserved — grace window',
      detail: grace.pulledAt
        ? 'A volunteer has marked this off the floor. It is still inside the grace window.'
        : 'A walk-in can buy it during the window. The hold deposit is then marked refunded. No card was charged, and the full rail price is still the shop price.',
    };
  }
  return {
    block: false,
    walkIn: false,
    status: mine.find((row) => row.status === 'queued')?.status ?? null,
    title: 'No till block',
    detail: 'No online hold is stopping an in-store sale.',
  };
}
