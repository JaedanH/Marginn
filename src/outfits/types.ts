import type { OutfitSlot } from './slots.ts';

export type OutfitSource = 'rail' | 'listing' | 'bundle';

export interface OutfitPiece {
  id: string;
  source: OutfitSource;
  slot: OutfitSlot | null;
  title: string;
  category: string;
  brand: string;
  style: string;
  sizeLabel: string;
  colour: string | null;
  priceGbp: number;
  shopId: string;
  shopName: string;
  town: string;
  photoUrl: string | null;
  reserved: boolean;
  practice: boolean;
}

export interface OutfitSlotFill {
  slot: OutfitSlot;
  piece: OutfitPiece;
}

export interface SavedOutfit {
  id: string;
  title: string;
  shareToken: string;
  slots: Partial<Record<OutfitSlot, OutfitPiece>>;
  createdAt: string;
  updatedAt: string;
}

export type BundleStatus = 'draft' | 'published' | 'unpublished' | 'reserved' | 'sold';

export interface BundleComponent {
  listingId: string;
  slot: OutfitSlot;
  title: string;
  priceGbp: number;
  photoUrl: string | null;
  category: string;
  sizeLabel: string;
  brand: string;
}

export interface OutfitBundle {
  id: string;
  organisationId: string;
  shopId: string;
  shopName: string;
  town: string;
  title: string;
  description: string;
  components: BundleComponent[];
  sumOfPartsGbp: number;
  bundlePriceGbp: number;
  coverPhotoUrls: string[];
  status: BundleStatus;
  attentionReason: string | null;
  collectionCode: string;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
