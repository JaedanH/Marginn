import { supabase } from '../supabaseClient';
import { CATEGORY_LABELS, type ShopCategory } from './pricingGuide';
import { loadPractice, type PracticeItem, type PracticeShop } from './practiceStore';

/** Columns a visitor is allowed to see. Online value and send-online are intentionally absent. */
export interface PublicRailItem {
  id: string;
  shopId: string;
  shopName: string;
  town: string;
  postcode: string;
  address: string;
  openingHours: string;
  category: string;
  brand: string;
  style: string;
  sizeLabel: string;
  condition: string;
  railPriceGbp: number;
  createdAt: string;
  imageUrl: string | null;
  reserved: boolean;
  /** True when the card came from this browser's practice session, not Supabase. */
  practice: boolean;
}

export interface RailFilters {
  town: string;
  postcode: string;
  category: string;
  size: string;
  brand: string;
  minPrice: string;
  maxPrice: string;
}

export const EMPTY_RAIL_FILTERS: RailFilters = {
  town: '',
  postcode: '',
  category: '',
  size: '',
  brand: '',
  minPrice: '',
  maxPrice: '',
};

interface BrowseRow {
  id: string;
  shop_id: string;
  shop_name: string;
  town: string | null;
  postcode: string | null;
  address: string | null;
  opening_hours: string | null;
  category: string;
  brand: string;
  style: string;
  size_label: string;
  condition: string;
  rail_price_gbp: number;
  created_at: string;
  image_url: string | null;
  reserved?: boolean;
}

function fromRow(row: BrowseRow, practice: boolean): PublicRailItem {
  return {
    id: row.id,
    shopId: row.shop_id,
    shopName: row.shop_name,
    town: row.town ?? '',
    postcode: row.postcode ?? '',
    address: row.address ?? '',
    openingHours: row.opening_hours ?? '',
    category: row.category,
    brand: row.brand,
    style: row.style,
    sizeLabel: row.size_label ?? '',
    condition: row.condition,
    railPriceGbp: Number(row.rail_price_gbp),
    createdAt: row.created_at,
    imageUrl: row.image_url && row.image_url.startsWith('http') ? row.image_url : null,
    reserved: row.reserved === true,
    practice,
  };
}

function practiceToRow(item: PracticeItem, shop: PracticeShop): BrowseRow | null {
  if (!shop.publicListing) return null;
  if (item.hiddenFromPublic || item.soldAt) return null;
  if (item.suggestedPriceGbp == null || item.priceSource !== 'shop_band') return null;
  const reservations = loadPractice().reservations.filter((hold) => hold.itemId === item.id);
  if (reservations.some((hold) => hold.status === 'sold_online_deposit_retained' || hold.status === 'sold_in_store' || hold.status === 'collected')) {
    return null;
  }
  const held = reservations.some((hold) =>
    hold.status === 'reserved_grace' && hold.reservedUntil != null && new Date(hold.reservedUntil).getTime() > Date.now(),
  );
  const ageDays = shop.listingMaxAgeDays || 14;
  const ageMs = Date.now() - new Date(item.createdAt).getTime();
  if (ageMs > ageDays * 24 * 60 * 60 * 1000) return null;
  return {
    id: item.id,
    shop_id: shop.id,
    shop_name: shop.name,
    town: shop.town,
    postcode: shop.postcode,
    address: shop.address,
    opening_hours: shop.openingHours,
    category: item.category,
    brand: item.brand,
    style: item.style,
    size_label: item.sizeLabel,
    condition: item.condition,
    rail_price_gbp: item.suggestedPriceGbp,
    created_at: item.createdAt,
    image_url: null,
    reserved: held,
  };
}

export function practiceRailItems(): PublicRailItem[] {
  const state = loadPractice();
  const shops = new Map(state.shops.map((shop) => [shop.id, shop]));
  return state.items
    .map((item) => {
      const shop = shops.get(item.shopId);
      if (!shop) return null;
      const row = practiceToRow(item, shop);
      return row ? fromRow(row, true) : null;
    })
    .filter((item): item is PublicRailItem => item != null)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

function matches(item: PublicRailItem, filters: RailFilters): boolean {
  const town = filters.town.trim().toLowerCase();
  const postcode = filters.postcode.replace(/\s/g, '').toLowerCase();
  const brand = filters.brand.trim().toLowerCase();
  const size = filters.size.trim().toLowerCase();
  if (town && !item.town.toLowerCase().includes(town)) return false;
  if (postcode && !item.postcode.replace(/\s/g, '').toLowerCase().startsWith(postcode)) return false;
  if (filters.category && item.category !== filters.category) return false;
  if (brand && !item.brand.toLowerCase().includes(brand)) return false;
  if (size && !item.sizeLabel.toLowerCase().includes(size)) return false;
  const min = filters.minPrice === '' ? null : Number(filters.minPrice);
  const max = filters.maxPrice === '' ? null : Number(filters.maxPrice);
  if (min != null && Number.isFinite(min) && item.railPriceGbp < min) return false;
  if (max != null && Number.isFinite(max) && item.railPriceGbp > max) return false;
  return true;
}

export async function loadPublicRail(filters: RailFilters): Promise<{
  items: PublicRailItem[];
  source: 'shop' | 'practice';
}> {
  const min = filters.minPrice === '' ? null : Number(filters.minPrice);
  const max = filters.maxPrice === '' ? null : Number(filters.maxPrice);
  const { data, error } = await supabase.rpc('charity_browse_items', {
    p_town: filters.town.trim() || null,
    p_postcode: filters.postcode.trim() || null,
    p_category: filters.category || null,
    p_size: filters.size.trim() || null,
    p_brand: filters.brand.trim() || null,
    p_min_price: min != null && Number.isFinite(min) ? min : null,
    p_max_price: max != null && Number.isFinite(max) ? max : null,
    p_id: null,
    p_limit: 60,
  });

  if (!error && Array.isArray(data)) {
    const remote = (data as BrowseRow[]).map((row) => fromRow(row, false)).filter((item) => matches(item, filters));
    if (remote.length > 0) return { items: remote, source: 'shop' };
  }

  const practice = practiceRailItems().filter((item) => matches(item, filters));
  return { items: practice, source: 'practice' };
}

export async function loadPublicRailItem(id: string): Promise<PublicRailItem | null> {
  const { data, error } = await supabase.rpc('charity_browse_items', {
    p_id: id,
    p_limit: 1,
  });
  if (!error && Array.isArray(data) && data.length > 0) {
    return fromRow((data as BrowseRow[])[0], false);
  }
  return practiceRailItems().find((item) => item.id === id) ?? null;
}

export function scannedAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return 'Scanned just now';
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return 'Scanned just now';
  if (hours < 24) return `Scanned ${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  return `Scanned ${days} day${days === 1 ? '' : 's'} ago`;
}

export function railTitle(item: Pick<PublicRailItem, 'category' | 'brand' | 'style'>): string {
  const category = CATEGORY_LABELS[item.category as ShopCategory] ?? item.category;
  return [item.brand, category, item.style].filter(Boolean).join(' · ');
}
