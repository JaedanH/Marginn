import { loadPractice, updatePractice } from '../charity/practiceStore.ts';
import type { OutfitBundle, OutfitPiece, SavedOutfit } from './types.ts';
import { colourFromText, slotForCategory } from './slots.ts';

const SHOPPER_KEY = 'marginn.shopper.outfits.v1';
const BUNDLE_KEY = 'marginn.shop.outfit.bundles.v1';
const STOCK_KEY = 'marginn.outfit.practice.stock.v1';

function readJson<T>(storage: Storage, key: string, fallback: T): T {
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function swatch(label: string, fill: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="640"><rect width="480" height="640" fill="${fill}"/><text x="240" y="330" text-anchor="middle" font-family="sans-serif" font-size="42" fill="#f6f4f0">${label}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function practiceOutfitStock(): OutfitPiece[] {
  const existing = readJson<OutfitPiece[] | null>(sessionStorage, STOCK_KEY, null);
  if (existing && existing.length > 0) return existing;
  const shop = loadPractice().shops[0];
  const shopId = shop?.id ?? 'practice-shop';
  const shopName = shop?.name ?? 'Practice shop';
  const town = shop?.town || 'Bristol';
  const rows: OutfitPiece[] = [
    piece('prac-shirt', 'rail', 'shirt', 'Navy oxford shirt', 'Uniqlo', 'oxford', 'M', 8, shopId, shopName, town, swatch('Shirt', '#1a3d2b')),
    piece('prac-hoodie', 'rail', 'hoodie', 'Grey hoodie', 'Nike', 'fleece', 'M', 12, shopId, shopName, town, swatch('Hoodie', '#2d5a40')),
    piece('prac-jeans', 'rail', 'jeans', 'Blue 501 jeans', "Levi's", 'straight denim', 'W32', 14, shopId, shopName, town, swatch('Jeans', '#122b1e')),
    piece('prac-skirt', 'rail', 'skirt', 'Black wool skirt', 'Cos', 'wool', 'M', 10, shopId, shopName, town, swatch('Skirt', '#24543a')),
    piece('prac-trainers', 'rail', 'trainers', 'White trainers', 'Adidas', 'leather', 'UK 8', 16, shopId, shopName, town, swatch('Trainers', '#3d6b52')),
    piece('prac-jacket', 'rail', 'jacket', 'Olive field jacket', 'Barbour', 'wax', 'M', 28, shopId, shopName, town, swatch('Jacket', '#1a3d2b')),
    piece('prac-coat', 'listing', 'coat', 'Navy wool coat', 'Jaeger', 'wool', 'M', 35, shopId, shopName, town, swatch('Coat', '#122b1e')),
    piece('prac-bag', 'rail', 'bag', 'Tan leather bag', 'Mulberry', 'leather', 'One size', 22, shopId, shopName, town, swatch('Bag', '#2d5a40')),
  ];
  sessionStorage.setItem(STOCK_KEY, JSON.stringify(rows));
  return rows;
}

function piece(
  id: string,
  source: OutfitPiece['source'],
  category: string,
  title: string,
  brand: string,
  style: string,
  sizeLabel: string,
  priceGbp: number,
  shopId: string,
  shopName: string,
  town: string,
  photoUrl: string,
): OutfitPiece {
  return {
    id,
    source,
    slot: slotForCategory(category),
    title,
    category,
    brand,
    style,
    sizeLabel,
    colour: colourFromText(title, style),
    priceGbp,
    shopId,
    shopName,
    town,
    photoUrl,
    reserved: false,
    practice: true,
  };
}

export function markPracticePieceReserved(id: string): void {
  const rows = practiceOutfitStock().map((row) => (row.id === id ? { ...row, reserved: true } : row));
  sessionStorage.setItem(STOCK_KEY, JSON.stringify(rows));
}

export function loadSavedOutfits(): SavedOutfit[] {
  return readJson<SavedOutfit[]>(localStorage, SHOPPER_KEY, []);
}

export function saveOutfit(outfit: SavedOutfit): SavedOutfit[] {
  const rows = loadSavedOutfits().filter((row) => row.id !== outfit.id);
  rows.unshift(outfit);
  localStorage.setItem(SHOPPER_KEY, JSON.stringify(rows));
  return rows;
}

export function outfitByShareToken(token: string): SavedOutfit | null {
  return loadSavedOutfits().find((row) => row.shareToken === token) ?? null;
}

export function loadBundles(): OutfitBundle[] {
  return readJson<OutfitBundle[]>(sessionStorage, BUNDLE_KEY, []);
}

export function saveBundles(bundles: OutfitBundle[]): void {
  sessionStorage.setItem(BUNDLE_KEY, JSON.stringify(bundles));
}

export function upsertBundle(bundle: OutfitBundle): OutfitBundle[] {
  const rows = loadBundles().filter((row) => row.id !== bundle.id);
  rows.unshift(bundle);
  saveBundles(rows);
  return rows;
}

export function publishedPracticeBundles(): OutfitBundle[] {
  return loadBundles().filter((row) => row.status === 'published');
}

/** Practice shops start with no reserve rules. Outfit reserve-all needs the shop to have chosen them. */
export function ensurePracticeReserveRules(): void {
  updatePractice((state) => {
    for (const shop of state.shops) {
      if (shop.holdDepositPercent == null) shop.holdDepositPercent = 10;
      if (shop.graceWindowHours == null) shop.graceWindowHours = 24;
      if (shop.maxConcurrentReserves == null) shop.maxConcurrentReserves = 8;
      shop.publicListing = true;
      if (!shop.town) shop.town = 'Bristol';
    }
  });
}

export function shopPracticeListings(): OutfitPiece[] {
  return practiceOutfitStock().map((row) => ({ ...row, source: 'listing' as const }));
}
