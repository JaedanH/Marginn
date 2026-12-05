import { loadPractice, updatePractice } from './practiceStore';

export interface Hold {
  id: string;
  itemId: string;
  depositGbp: number;
  collectionCode: string;
  reservedUntil: string;
  status: 'held' | 'collected' | 'released';
  payment: 'not_charged';
}

function code(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

/** Practice holds are stored on this browser. No card is charged. */
export function reservePracticeItem(itemId: string): Hold {
  const state = loadPractice();
  const item = state.items.find((row) => row.id === itemId);
  const shop = state.shops.find((row) => row.id === item?.shopId) ?? state.shops[0];
  if (!item || item.suggestedPriceGbp == null) {
    throw new Error('That item is not on the practice rail.');
  }
  const existing = state.reservations.find(
    (hold) => hold.itemId === itemId && hold.status === 'held' && new Date(hold.reservedUntil).getTime() > Date.now(),
  );
  if (existing) return existing;
  const hold: Hold = {
    id: crypto.randomUUID(),
    itemId,
    depositGbp: shop?.depositFlatGbp ?? 2,
    collectionCode: code(),
    reservedUntil: new Date(Date.now() + (shop?.holdHours ?? 24) * 3600_000).toISOString(),
    status: 'held',
    payment: 'not_charged',
  };
  updatePractice((next) => {
    next.reservations.push(hold);
  });
  return hold;
}

export function practiceHolds(): Hold[] {
  return loadPractice().reservations.filter((hold) => hold.status === 'held' && new Date(hold.reservedUntil).getTime() > Date.now());
}

export function collectPracticeHold(id: string, enteredCode: string): void {
  updatePractice((state) => {
    const hold = state.reservations.find((row) => row.id === id);
    if (!hold) throw new Error('Reservation not found');
    if (hold.collectionCode !== enteredCode.trim()) throw new Error('Collection code does not match');
    hold.status = 'collected';
    const item = state.items.find((row) => row.id === hold.itemId);
    if (item) item.soldAt = new Date().toISOString();
  });
}
