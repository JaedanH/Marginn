/**
 * Practice-mode state for the shop floor when nobody is signed in,
 * or when the charity tables are not in the database yet.
 * Kept in sessionStorage on this browser only. Never presented as shop records.
 */

import type { ShopCategory, ShopCondition } from './pricingGuide';
import type { OnlineReason, OnlineValueSource, PriceSource } from './priceAdvice';
import type { IdentificationSource } from './identifyItem';

const KEY = 'marginn.charity.practice.v1';

export interface PracticeShop {
  id: string;
  name: string;
  town: string;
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
  createdAt: string;
}

export interface PracticeState {
  organisationName: string;
  shops: PracticeShop[];
  members: PracticeMember[];
  items: PracticeItem[];
  activeShopId: string;
  sessionLabel: string;
}

function emptyState(): PracticeState {
  const shopId = 'practice-shop';
  return {
    organisationName: 'Practice charity',
    shops: [{ id: shopId, name: 'Practice shop', town: 'This browser' }],
    members: [],
    items: [],
    activeShopId: shopId,
    sessionLabel: 'This bag',
  };
}

export function loadPractice(): PracticeState {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw) as PracticeState;
    if (!parsed?.shops?.length) return emptyState();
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
