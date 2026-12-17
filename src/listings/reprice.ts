import type { PriceEvent, SellingStrategy, WorkflowListing } from './workflow.ts';

const MIN_PRICE = 0.01;

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function resolveFloor(listing: Pick<WorkflowListing, 'floorPriceGbp' | 'tracking'>, minMarginPct = 0): number {
  const explicit = listing.floorPriceGbp;
  if (explicit != null && Number.isFinite(explicit) && explicit > 0) return roundMoney(explicit);
  const cost = listing.tracking.costGbp ?? 0;
  const withMargin = cost * (1 + Math.max(0, minMarginPct) / 100);
  return roundMoney(Math.max(MIN_PRICE, withMargin));
}

/** Next scheduled price. Never under the floor, and never a rise. */
export function nextDrop(current: number, stepPct: number, floor: number): { next: number; held: boolean } {
  if (!Number.isFinite(current) || current <= 0) return { next: current, held: true };
  const raw = roundMoney(current * (1 - stepPct / 100));
  const bounded = roundMoney(Math.max(floor, raw, MIN_PRICE));
  if (bounded >= current - 0.001) return { next: roundMoney(current), held: true };
  return { next: bounded, held: false };
}

export function repriceAnchor(listing: Pick<WorkflowListing, 'lastRepriceAt' | 'approvedAt' | 'createdAt'>): string {
  return listing.lastRepriceAt || listing.approvedAt || listing.createdAt;
}

export function relistAnchor(listing: Pick<WorkflowListing, 'lastRelistAt' | 'approvedAt' | 'createdAt'>): string {
  return listing.lastRelistAt || listing.approvedAt || listing.createdAt;
}

export function isDue(anchorIso: string, everyDays: number, nowMs: number): boolean {
  const anchor = Date.parse(anchorIso);
  if (!Number.isFinite(anchor) || !Number.isInteger(everyDays) || everyDays < 1) return false;
  return nowMs >= anchor + everyDays * 86400000;
}

export interface DropPreview {
  at: string;
  priceGbp: number;
  held: boolean;
  dueNow: boolean;
}

export function previewDrops(
  listing: WorkflowListing,
  strategy: SellingStrategy | null,
  nowMs: number,
  steps = 4,
): DropPreview[] {
  if (!strategy || strategy.kind !== 'reprice_relist') return [];
  const every = strategy.repriceEveryDays;
  const step = strategy.priceStepPct;
  if (every == null || step == null) return [];
  const floor = resolveFloor(listing);
  const rows: DropPreview[] = [];
  let price = listing.priceGbp;
  let cursor = Date.parse(repriceAnchor(listing));
  if (!Number.isFinite(cursor)) return [];
  for (let index = 0; index < steps; index += 1) {
    cursor += every * 86400000;
    const drop = nextDrop(price, step, floor);
    const dueNow = cursor <= nowMs;
    rows.push({
      at: new Date(cursor).toISOString(),
      priceGbp: drop.next,
      held: drop.held,
      dueNow,
    });
    price = drop.next;
    if (drop.held) break;
  }
  return rows;
}

export interface RepriceRun {
  listings: WorkflowListing[];
  events: Array<PriceEvent & { listingId: string; title: string }>;
  checked: number;
  changed: number;
}

export function runDueReprices(
  listings: readonly WorkflowListing[],
  strategies: readonly SellingStrategy[],
  nowIso: string,
): RepriceRun {
  const nowMs = Date.parse(nowIso);
  const events: RepriceRun['events'] = [];
  let checked = 0;
  let changed = 0;
  const nextListings = listings.map((listing) => {
    if (listing.status !== 'active' || !Number.isFinite(nowMs)) return listing;
    const strategy = strategies.find((row) => row.id === listing.strategyId);
    if (!strategy || strategy.kind !== 'reprice_relist') return listing;
    checked += 1;
    let current = listing;
    const priceDue = strategy.repriceEveryDays != null
      && strategy.priceStepPct != null
      && isDue(repriceAnchor(current), strategy.repriceEveryDays, nowMs);
    if (priceDue && strategy.priceStepPct != null) {
      const floor = resolveFloor(current);
      const drop = nextDrop(current.priceGbp, strategy.priceStepPct, floor);
      const event: PriceEvent = {
        id: `${current.id}:price:${nowIso}`,
        at: nowIso,
        kind: drop.held ? 'held_at_floor' : 'price_drop',
        previousGbp: roundMoney(current.priceGbp),
        nextGbp: drop.next,
        floorGbp: floor,
        detail: drop.held
          ? `Held at the floor of £${floor.toFixed(2)}.`
          : `Scheduled drop of ${strategy.priceStepPct}% from £${current.priceGbp.toFixed(2)} to £${drop.next.toFixed(2)}. Floor £${floor.toFixed(2)}.`,
      };
      events.push({ ...event, listingId: current.id, title: current.title });
      current = {
        ...current,
        priceGbp: drop.next,
        lastRepriceAt: nowIso,
        updatedAt: nowIso,
        priceEvents: [...(current.priceEvents ?? []), event],
      };
      changed += 1;
    }
    const relistDue = strategy.relistEveryDays != null
      && isDue(relistAnchor(current), strategy.relistEveryDays, nowMs);
    if (relistDue) {
      const event: PriceEvent = {
        id: `${current.id}:relist:${nowIso}`,
        at: nowIso,
        kind: 'relist',
        previousGbp: current.priceGbp,
        nextGbp: current.priceGbp,
        floorGbp: resolveFloor(current),
        detail: 'Relist is due. Official channels are refreshed when their API is connected. Partner channels stay on the assisted reminder.',
      };
      events.push({ ...event, listingId: current.id, title: current.title });
      current = {
        ...current,
        lastRelistAt: nowIso,
        updatedAt: nowIso,
        priceEvents: [...(current.priceEvents ?? []), event],
      };
      changed += 1;
    }
    return current;
  });
  return { listings: nextListings, events, checked, changed };
}

export function setFloorPrice(
  listing: WorkflowListing,
  floor: number | null,
  at: string,
): { ok: true; listing: WorkflowListing } | { ok: false; error: string } {
  if (floor == null) return { ok: true, listing: { ...listing, floorPriceGbp: null, updatedAt: at } };
  if (!Number.isFinite(floor) || floor <= 0 || floor > 5000) {
    return { ok: false, error: 'Floor price must be greater than £0 and at most £5,000.' };
  }
  const rounded = roundMoney(floor);
  if (rounded > listing.priceGbp) {
    return { ok: false, error: 'Floor price cannot be above the current price.' };
  }
  return { ok: true, listing: { ...listing, floorPriceGbp: rounded, updatedAt: at } };
}
