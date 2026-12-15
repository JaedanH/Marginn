import type { ShopCategory } from '../pricingGuide';
import { classifyCategory } from './clipCategory';
import { readImageText } from './ocr';
import { categoryFromWords, parseLabelText } from './parseLabel';
import type { IdentificationDraft, ScanPhoto } from './types';

const HOSTED_FLAG = import.meta.env.VITE_HOSTED_VISION_ENABLED as string | undefined;
const HOSTED_URL = import.meta.env.VITE_HOSTED_VISION_URL as string | undefined;

/**
 * Default engine: Tesseract on the label shots, CLIP on the front shot.
 * A hosted vision URL is used only when VITE_HOSTED_VISION_ENABLED=true.
 * It is off unless that flag is set. No key is baked in.
 */
export async function identifyPhotos(
  photos: ScanPhoto[],
  options: { clip?: boolean } = {},
): Promise<IdentificationDraft> {
  const labels = photos.filter((photo) => photo.role === 'brand_label' || photo.role === 'care_label' || photo.role === 'extra');
  const front = photos.find((photo) => photo.role === 'front') ?? photos[0];
  const ocrParts: string[] = [];
  for (const photo of labels.length > 0 ? labels : photos.slice(0, 1)) {
    ocrParts.push(await readImageText(photo.file));
  }
  const parsed = parseLabelText(ocrParts.join('\n'));
  const fromWords = categoryFromWords(parsed.rawText);

  let category: ShopCategory | null = fromWords.category;
  let categoryConfidence = fromWords.confidence;
  let categorySource = fromWords.category ? 'label-words' : 'unset';
  const notes = [
    parsed.rawText
      ? `Label text read: “${parsed.rawText}”.`
      : 'No words were read from the photos.',
    parsed.brand
      ? `Brand “${parsed.brand}” is in that text as its own word.`
      : parsed.brandGuess
        ? `Brand guess “${parsed.brandGuess}” is ${Math.round(parsed.brandGuessConfidence * 100)}% confident. Check it before trusting the price. It is not in the price search yet.`
        : 'No brand was filled in. Confirm it or leave it unknown.',
  ];

  if (options.clip && front) {
    const clip = await classifyCategory(front.file);
    if (clip.error) {
      notes.push(`CLIP category was not used (${clip.error}). Pick the category yourself.`);
    } else if (clip.category && clip.confidence > categoryConfidence) {
      category = clip.category;
      categoryConfidence = clip.confidence;
      categorySource = 'clip-vit-base-patch32';
      notes.push(`Category is a CLIP zero-shot guess (${Math.round(clip.confidence * 100)}%). Confirm it.`);
    }
  }

  if (!options.clip) {
    notes.push('CLIP category is off. Tick it to download the open model, or tap a category.');
  }

  if (HOSTED_FLAG === 'true' && HOSTED_URL && front) {
    notes.push('Hosted vision is enabled. This build still shows the open-model read first.');
    await tryHosted(HOSTED_URL, front.file, notes);
  }

  notes.push('Condition is not estimated. Choose Good, Fair, or Worn.');

  return {
    engine: categorySource === 'clip-vit-base-patch32' ? 'tesseract+clip' : 'tesseract',
    category: { value: category, confidence: categoryConfidence, source: categorySource },
    brand: {
      value: parsed.brand || parsed.brandGuess,
      confidence: parsed.brand ? parsed.brandConfidence : parsed.brandGuessConfidence,
      source: 'tesseract-lexicon',
    },
    colour: { value: '', confidence: 0.1, source: 'unset' },
    material: { value: parsed.material, confidence: parsed.materialConfidence, source: 'tesseract' },
    sizeLabel: { value: parsed.sizeLabel, confidence: parsed.sizeConfidence, source: 'tesseract' },
    condition: { value: null, confidence: 0.1, source: 'staff' },
    style: { value: '', confidence: 0.1, source: 'unset' },
    productLine: parsed.productLine,
    rawOcr: parsed.rawText,
    note: notes.join(' '),
  };
}

async function tryHosted(url: string, file: Blob, notes: string[]) {
  try {
    const body = new FormData();
    body.append('image', file, 'front.jpg');
    const response = await fetch(url, { method: 'POST', body });
    if (!response.ok) {
      notes.push(`Hosted vision returned ${response.status}. The open-model read is unchanged.`);
      return;
    }
    notes.push('Hosted vision responded. Its JSON is not applied automatically in this build.');
  } catch {
    notes.push('Hosted vision could not be reached. The open-model read is unchanged.');
  }
}
