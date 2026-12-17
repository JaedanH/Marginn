/**
 * Practice-mode state for the shop floor when nobody is signed in,
 * or when the charity tables are not in the database yet.
 * Kept in sessionStorage on this browser only. Never presented as shop records.
 */

import type { IdentificationSource } from './identifyItem';
import { settleReservations, type ReservationRecord, type ReservationStatus } from './reserveRules';
import type { PostageLabelRecord } from './postage';
import type { OnlineReason, OnlineValueSource, PriceSource } from './priceAdvice';
import type { ShopCategory, ShopCondition } from './pricingGuide';

const KEY = 'marginn.charity.practice.v1';

export interface PracticeShop {
  id: string;
  name: string;
  town: string;
  postcode: string;
  address: string;
  openingHours: string;
  /** Off until the shop turns the public rail on. */
  publicListing: boolean;
  listingMaxAgeDays: number;
  railRatio: number;
  sendOnlineThresholdGbp: number;
  outcomes: Array<'sold_fast' | 'sold' | 'reduced' | 'unsold'>;
  /** Legacy flat deposit. Not used for new reserves. */
  depositFlatGbp?: number;
  /** Legacy hold length. Not used for new reserves. */
  holdHours?: number;
  /** Null until this shop saves it. 0 means no deposit. */
  holdDepositPercent: number | null;
  /** Null until this shop saves it. 0 means no grace window. */
  graceWindowHours: number | null;
  /** Null until this shop saves it. */
  maxConcurrentReserves: number | null;
  donorMessagesEnabled: boolean;
  donorTemplate: string;
  postageGbp: number;
  /** Commission on an online sale. Stored as a fraction, 0.06 = 6%. Not collected. */
  commissionRate: number;
}

export interface PracticeMember {
  id: string;
  email: string;
  role: 'shop_manager' | 'volunteer' | 'chain_admin';
  shopId: string | null;
  status: 'invited';
}

export interface PracticeItem {
  id: string;
  shopId: string;
  category: ShopCategory;
  brand: string;
  style: string;
  condition: ShopCondition;
  suggestedPriceGbp: number | null;
  lowGbp: number | null;
  highGbp: number | null;
  priceSource: PriceSource;
  sellOnline: boolean;
  onlineReason: OnlineReason | null;
  onlineValueGbp: number | null;
  onlineValueSource: OnlineValueSource;
  identificationSource: IdentificationSource;
  giftAid: boolean;
  donorReference: string;
  sizeLabel: string;
  hiddenFromPublic: boolean;
  soldAt: string | null;
  donorOptIn: boolean;
  barcode?: string;
  createdAt: string;
}

export interface PracticeMarketplaceListing {
  id: string;
  title: string;
  description: string;
  priceGbp: number;
  condition: string;
  sizeLabel: string;
  category: string;
  brand: string;
  shopName: string;
  town: string;
  status: 'listed' | 'reserved' | 'sold' | 'withdrawn';
  fulfilment: 'none' | 'collect' | 'post';
  trackingNumber: string;
  collectionCode: string;
  /** Sandbox cross-list. Not connected until the shop completes eBay OAuth. */
  ebayStatus: 'not_connected' | 'sandbox_published';
  ebayListingId: string;
  postageGbp: number;
  createdAt: string;
  /** none until a label exists, then ready to dispatch, then dispatched. */
  labelStatus: 'none' | 'ready_to_dispatch' | 'dispatched';
  postageLabel: PostageLabelRecord | null;
}

export type PracticeReservation = ReservationRecord;

export interface PracticeState {
  organisationName: string;
  shops: PracticeShop[];
  members: PracticeMember[];
  items: PracticeItem[];
  reservations: PracticeReservation[];
  listings: PracticeMarketplaceListing[];
  activeShopId: string;
  sessionLabel: string;
}

function emptyState(): PracticeState {
  const shopId = 'practice-shop';
  return {
    organisationName: 'Practice charity',
    shops: [{
      id: shopId,
      name: 'Practice shop',
      town: '',
      postcode: '',
      address: '',
      openingHours: '',
      publicListing: false,
      listingMaxAgeDays: 14,
      railRatio: 0.4,
      sendOnlineThresholdGbp: 25,
      outcomes: [],
      holdDepositPercent: null,
      graceWindowHours: null,
      maxConcurrentReserves: null,
      donorMessagesEnabled: false,
      donorTemplate: 'Your {item} sold for £{price}. If Gift Aid applies, the claim is 25p per £1. This is not an HMRC submission.',
      postageGbp: 3.95,
      commissionRate: 0.06,
    }],
    members: [],
    items: [],
    reservations: [],
    listings: [],
    activeShopId: shopId,
    sessionLabel: 'This bag',
  };
}

function normalizeReservation(
  row: Partial<PracticeReservation> & { status?: string },
  activeShopId: string,
  items: PracticeItem[],
): PracticeReservation {
  const item = items.find((entry) => entry.id === row.itemId);
  const rawStatus = String(row.status ?? '');
  const raw = rawStatus === 'held' ? 'reserved_grace' : rawStatus;
  const status: ReservationStatus = raw === 'queued'
    || raw === 'reserved_grace'
    || raw === 'sold_online_deposit_retained'
    || raw === 'collected'
    || raw === 'sold_in_store'
    || raw === 'released'
    ? raw
    : 'released';
  return {
    id: row.id ?? crypto.randomUUID(),
    itemId: row.itemId ?? '',
    shopId: row.shopId || item?.shopId || activeShopId,
    railPriceGbp: row.railPriceGbp ?? item?.suggestedPriceGbp ?? 0,
    depositGbp: row.depositGbp ?? 0,
    depositPercent: row.depositPercent ?? 0,
    balanceDueGbp: row.balanceDueGbp ?? item?.suggestedPriceGbp ?? 0,
    collectionCode: row.collectionCode ?? '',
    reservedUntil: row.reservedUntil ?? null,
    status,
    payment: 'not_charged',
    depositOutcome: row.depositOutcome ?? 'none',
    pulledAt: row.pulledAt ?? null,
    createdAt: row.createdAt ?? new Date().toISOString(),
  };
}

export function loadPractice(): PracticeState {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as PracticeState;
    if (!parsed?.shops?.length) return emptyState();
    const shopDefaults: Omit<PracticeShop, 'id' | 'name' | 'town'> = {
      postcode: '',
      address: '',
      openingHours: '',
      publicListing: false,
      listingMaxAgeDays: 14,
      railRatio: 0.4,
      sendOnlineThresholdGbp: 25,
      outcomes: [],
      holdDepositPercent: null,
      graceWindowHours: null,
      maxConcurrentReserves: null,
      donorMessagesEnabled: false,
      donorTemplate: 'Your {item} sold for £{price}. If Gift Aid applies, the claim is 25p per £1. This is not an HMRC submission.',
      postageGbp: 3.95,
      commissionRate: 0.06,
    };
    parsed.shops = parsed.shops.map((shop) => ({
      ...shopDefaults,
      ...shop,
      holdDepositPercent: shop.holdDepositPercent ?? null,
      graceWindowHours: shop.graceWindowHours ?? null,
      maxConcurrentReserves: shop.maxConcurrentReserves ?? null,
    }));
    parsed.items = (parsed.items ?? []).map((item) => ({
      ...{
        sizeLabel: '',
        hiddenFromPublic: false,
        soldAt: null as string | null,
        giftAid: false,
        donorReference: '',
        donorOptIn: false,
        barcode: '',
      },
      ...item,
    }));
    parsed.reservations = (parsed.reservations ?? []).map((row) =>
      normalizeReservation(row, parsed.activeShopId, parsed.items),
    );
    const settled = settleReservations(
      parsed.reservations,
      (shopId) => {
        const shop = parsed.shops.find((entry) => entry.id === shopId);
        return {
          holdDepositPercent: shop?.holdDepositPercent ?? null,
          graceWindowHours: shop?.graceWindowHours ?? null,
          maxConcurrentReserves: shop?.maxConcurrentReserves ?? null,
        };
      },
      Date.now(),
    );
    parsed.reservations = settled.reservations;
    if (settled.changed) savePractice(parsed);
    parsed.listings = (parsed.listings ?? []).map((row) => ({
      ...row,
      labelStatus: row.labelStatus ?? 'none',
      postageLabel: row.postageLabel ?? null,
    }));
    return parsed;
  } catch {
    return emptyState();
  }
}

export function savePractice(state: PracticeState) {
  sessionStorage.setItem(KEY, JSON.stringify(state));
}

export function updatePractice(mutator: (state: PracticeState) => void): PracticeState {
  const next = loadPractice();
  mutator(next);
  savePractice(next);
  return next;
}
