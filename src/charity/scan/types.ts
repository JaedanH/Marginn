import type { ShopCategory, ShopCondition } from '../pricingGuide';

/** One field the volunteer can accept or correct. Low confidence is highlighted. */
export interface ScanField<T> {
  value: T;
  confidence: number;
  /** Where the value came from. Seed and unavailable are not model reads. */
  source: string;
}

export type ScanPhotoRole = 'front' | 'brand_label' | 'care_label' | 'extra';

export interface ScanPhoto {
  role: ScanPhotoRole;
  file: Blob;
}

export interface IdentificationDraft {
  engine: string;
  category: ScanField<ShopCategory | null>;
  brand: ScanField<string>;
  colour: ScanField<string>;
  material: ScanField<string>;
  sizeLabel: ScanField<string>;
  condition: ScanField<ShopCondition | null>;
  style: ScanField<string>;
  productLine: string;
  /** Exact text Tesseract returned, before any brand lexicon. */
  rawOcr: string;
  note: string;
}

export interface IdentificationEngine {
  id: string;
  /** Human description, including licence, for the result screen. */
  label: string;
  identify(photos: ScanPhoto[]): Promise<Partial<IdentificationDraft>>;
}

export const LOW_CONFIDENCE = 0.55;
