import type { ShopCategory } from '../pricingGuide';

/**
 * Zero-shot category with OpenAI CLIP via Transformers.js.
 * Model: Xenova/clip-vit-base-patch32 (ONNX conversion of CLIP, MIT).
 * Library: @xenova/transformers, Apache-2.0.
 * Loaded only when this function is called. Not used for brand or price.
 */

const LABELS: Array<{ category: ShopCategory; text: string }> = [
  { category: 'tshirt', text: 'a t-shirt' },
  { category: 'shirt', text: 'a button shirt' },
  { category: 'jeans', text: 'a pair of jeans' },
  { category: 'trousers', text: 'a pair of trousers' },
  { category: 'dress', text: 'a dress' },
  { category: 'skirt', text: 'a skirt' },
  { category: 'jacket', text: 'a jacket' },
  { category: 'coat', text: 'a coat' },
  { category: 'knitwear', text: 'a knitted jumper' },
  { category: 'hoodie', text: 'a hoodie' },
  { category: 'trainers', text: 'a pair of trainers' },
  { category: 'shoes', text: 'a pair of shoes' },
  { category: 'bag', text: 'a handbag' },
];

export interface ClipCategoryResult {
  category: ShopCategory | null;
  confidence: number;
  top: Array<{ category: ShopCategory; score: number }>;
  error?: string;
}

export async function classifyCategory(image: Blob | string): Promise<ClipCategoryResult> {
  try {
    const { pipeline, env } = await import('@xenova/transformers');
    env.allowLocalModels = false;
    const classifier = await pipeline('zero-shot-image-classification', 'Xenova/clip-vit-base-patch32');
    const output = await classifier(image, LABELS.map((label) => label.text));
    const ranked = (output as Array<{ label: string; score: number }>)
      .map((row) => ({
        category: LABELS.find((label) => label.text === row.label)?.category ?? 'other',
        score: row.score,
      }))
      .sort((a, b) => b.score - a.score);
    const best = ranked[0];
    return {
      category: best && best.score >= 0.2 ? best.category : null,
      confidence: best?.score ?? 0,
      top: ranked.slice(0, 3),
    };
  } catch (err) {
    return {
      category: null,
      confidence: 0,
      top: [],
      error: err instanceof Error ? err.message : 'CLIP did not load',
    };
  }
}
