/**
 * Accuracy harness for the open scan engines.
 * Run: node --experimental-strip-types tools/eval-scan/eval.ts
 *
 * Label photos are drawn here (synthetic, for OCR).
 * Garment photos are downloaded from Wikimedia Commons and kept only when the
 * file licence is CC0, CC BY, or CC BY-SA. They are not committed.
 */
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchBrand, parseLabelText } from '../../src/charity/scan/parseLabel.ts';
import { readImageText, terminateOcr } from '../../src/charity/scan/ocr.ts';
import { classifyCategory } from '../../src/charity/scan/clipCategory.ts';
import { quotePrice, seedOnlineGbp } from '../../src/charity/scan/pricing.ts';
import type { ShopCategory, ShopCondition } from '../../src/charity/pricingGuide.ts';

const root = path.dirname(fileURLToPath(import.meta.url));
const imageDir = path.join(root, 'images');

interface OcrCase {
  file: string;
  brand: string;
  size: string;
  materialIncludes: string;
}

interface PhotoCase {
  title: string;
  url: string;
  page: string;
  licence: string;
  category: ShopCategory;
  /** Author estimate of a typical online asking price. Not an eBay sold median. */
  referenceOnlineGbp: number;
  condition: ShopCondition;
}

const OCR_CASES: OcrCase[] = [
  { file: 'label-nike.png', brand: 'Nike', size: 'M', materialIncludes: 'cotton' },
  { file: 'label-levis.png', brand: "Levi's", size: '32x32', materialIncludes: 'cotton' },
  { file: 'label-gap.png', brand: 'Gap', size: 'UK 12', materialIncludes: 'polyester' },
];

async function drawLabels() {
  const py = `
from PIL import Image, ImageDraw, ImageFont
import os
font = ImageFont.truetype("/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf", 72)
specs = [
  ("label-nike.png", "NIKE\\nSIZE M\\n100% COTTON"),
  ("label-levis.png", "LEVI'S\\n32x32\\n100% COTTON"),
  ("label-gap.png", "GAP\\nUK 12\\n65% POLYESTER"),
]
os.makedirs(${JSON.stringify(imageDir)}, exist_ok=True)
for name, text in specs:
    im = Image.new("RGB", (900, 280), "white")
    d = ImageDraw.Draw(im)
    y = 30
    for line in text.split("\\n"):
        d.text((40, y), line, fill="black", font=font)
        y += 70
    im.save(os.path.join(${JSON.stringify(imageDir)}, name))
`;
  const run = spawnSync('python3', ['-c', py], { encoding: 'utf8' });
  if (run.status !== 0) {
    throw new Error(run.stderr || 'Could not draw label images. Is Pillow installed?');
  }
}

async function commonsByTitle(titles: string[]): Promise<Map<string, { title: string; url: string; page: string; licence: string }>> {
  const api = new URL('https://commons.wikimedia.org/w/api.php');
  api.searchParams.set('action', 'query');
  api.searchParams.set('titles', titles.join('|'));
  api.searchParams.set('prop', 'imageinfo');
  api.searchParams.set('iiprop', 'url|extmetadata');
  api.searchParams.set('iiurlwidth', '480');
  api.searchParams.set('format', 'json');
  const response = await fetch(api, {
    headers: { 'User-Agent': 'MarginnEval/1.0 (charity shop scan accuracy; local harness)' },
  });
  const body = await response.json() as {
    query?: { pages?: Record<string, { title?: string; missing?: string; imageinfo?: Array<{ thumburl?: string; url?: string; descriptionurl?: string; extmetadata?: Record<string, { value?: string }> }> }> };
  };
  const out = new Map<string, { title: string; url: string; page: string; licence: string }>();
  for (const page of Object.values(body.query?.pages ?? {})) {
    if (!page.title || page.missing !== undefined) continue;
    const info = page.imageinfo?.[0];
    const licence = info?.extmetadata?.LicenseShortName?.value ?? '';
    const url = info?.thumburl || info?.url;
    if (!url || !/cc0|public domain|cc by/i.test(licence)) continue;
    out.set(page.title, { title: page.title, url, page: info?.descriptionurl ?? '', licence });
  }
  return out;
}

async function commonsSearch(query: string): Promise<Array<{ title: string; url: string; page: string; licence: string }>> {
  const api = new URL('https://commons.wikimedia.org/w/api.php');
  api.searchParams.set('action', 'query');
  api.searchParams.set('generator', 'search');
  api.searchParams.set('gsrsearch', query);
  api.searchParams.set('gsrnamespace', '6');
  api.searchParams.set('gsrlimit', '8');
  api.searchParams.set('prop', 'imageinfo');
  api.searchParams.set('iiprop', 'url|extmetadata');
  api.searchParams.set('format', 'json');
  api.searchParams.set('origin', '*');
  const response = await fetch(api, {
    headers: { 'User-Agent': 'MarginnEval/1.0 (charity shop scan accuracy; local harness)' },
  });
  const body = await response.json() as {
    query?: { pages?: Record<string, { title: string; imageinfo?: Array<{ url: string; descriptionurl?: string; extmetadata?: Record<string, { value?: string }> }> }> };
  };
  const pages = Object.values(body.query?.pages ?? {});
  return pages.flatMap((page) => {
    const info = page.imageinfo?.[0];
    if (!info?.url) return [];
    const licence = info.extmetadata?.LicenseShortName?.value ?? '';
    const ok = /cc0|public domain|cc by/i.test(licence);
    if (!ok) return [];
    return [{ title: page.title, url: info.url, page: info.descriptionurl ?? '', licence }];
  });
}

async function download(url: string, dest: string) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'MarginnEval/1.0 (charity shop scan accuracy; local harness)' },
  });
  if (!response.ok) throw new Error(`download ${response.status} ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  await writeFile(dest, bytes);
}

/** The matcher this branch used when the demo reported Nike at a flat 82%. */
function legacyIncludesBrand(raw: string): string {
  const lexicon = ['nike', 'cos', 'gap', 'hm', 'h&m', 'next', "levi's", 'levis', 'tu '];
  const lower = ` ${raw.toLowerCase()} `;
  for (const needle of lexicon) {
    if (!lower.includes(needle.trim())) continue;
    if (needle.includes('levi')) return "Levi's";
    if (needle === 'hm' || needle === 'h&m') return 'H&M';
    const word = needle.trim();
    return word.charAt(0).toUpperCase() + word.slice(1);
  }
  return '';
}

const BRAND_CASES: Array<{ name: string; text: string; expected: string }> = [
  { name: 'demo label text', text: 'NIKE SIZE M 100% COTTON', expected: 'Nike' },
  { name: 'nike alone', text: 'NIKE', expected: 'Nike' },
  { name: 'levis label', text: "LEVI'S 32x32 100% COTTON", expected: "Levi's" },
  { name: 'gap alone', text: 'GAP', expected: 'Gap' },
  { name: 'h and m', text: 'H&M', expected: 'H&M' },
  { name: 'viscose not cos', text: '100% VISCOSE', expected: '' },
  { name: 'cotton only', text: '100% COTTON', expected: '' },
  { name: 'size only', text: 'SIZE M', expected: '' },
  { name: 'gap inside a sentence', text: 'THE GAP BETWEEN SIZES', expected: '' },
  { name: 'care words', text: 'MACHINE WASH COLD', expected: '' },
  { name: 'unlike', text: 'UNLIKE THE OTHERS', expected: '' },
  { name: 'nikesize one token', text: 'NIKESIZE', expected: '' },
  { name: 'n1ke lookalike', text: 'N1KE', expected: '' },
  { name: 'next in a sentence', text: 'NEXT DAY DELIVERY', expected: '' },
  { name: 'ohm contains hm', text: 'OHM RESISTOR', expected: '' },
  { name: 'viscose cotton mix', text: 'COTTON VISCOSE MIX', expected: '' },
];

function brandFalsePositiveRate(
  predict: (text: string) => string,
): { rate: string; falsePositives: string[] } {
  const negatives = BRAND_CASES.filter((item) => item.expected === '');
  const falsePositives = negatives.filter((item) => predict(item.text) !== '');
  return {
    rate: pct(falsePositives.length, negatives.length),
    falsePositives: falsePositives.map((item) => `${item.name} → ${predict(item.text)}`),
  };
}

function pct(correct: number, total: number): string {
  if (total === 0) return 'n/a';
  return `${Math.round((100 * correct) / total)}% (${correct}/${total})`;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

async function main() {
  await mkdir(imageDir, { recursive: true });
  await drawLabels();

  let brandHits = 0;
  let sizeHits = 0;
  let materialHits = 0;
  for (const item of OCR_CASES) {
    const text = await readImageText(path.join(imageDir, item.file));
    const parsed = parseLabelText(text);
    if (parsed.brand.toLowerCase() === item.brand.toLowerCase()) brandHits += 1;
    if (parsed.sizeLabel.replace(/\s/g, '').toLowerCase() === item.size.replace(/\s/g, '').toLowerCase()) sizeHits += 1;
    if (parsed.material.toLowerCase().includes(item.materialIncludes)) materialHits += 1;
    console.log('OCR', item.file, JSON.stringify({ text: text.replace(/\s+/g, ' ').trim(), parsed }));
  }

  const tshirtPath = path.join(imageDir, 'tshirt.jpg');
  let tshirtOcr = '';
  try {
    tshirtOcr = (await readImageText(tshirtPath)).replace(/\s+/g, ' ').trim();
    console.log('OCR tshirt.jpg', JSON.stringify(tshirtOcr));
  } catch {
    tshirtOcr = '';
  }
  const tshirtBrand = matchBrand(tshirtOcr).brand;

  const before = brandFalsePositiveRate(legacyIncludesBrand);
  const after = brandFalsePositiveRate((text) => matchBrand(text).brand);
  const positives = BRAND_CASES.filter((item) => item.expected !== '');
  const positiveHits = positives.filter((item) => matchBrand(item.text).brand === item.expected).length;

  const named: Array<{ title: string; category: ShopCategory; referenceOnlineGbp: number }> = [
    { title: 'File:Blue Jeans from the rear.jpg', category: 'jeans', referenceOnlineGbp: 28 },
    { title: 'File:T-shirt.jpg', category: 'tshirt', referenceOnlineGbp: 14 },
    { title: 'File:Knitted Sweater.jpg', category: 'knitwear', referenceOnlineGbp: 25 },
    { title: 'File:Leather handbag by Les cuirs d\'Agathe (DSC07738).jpg', category: 'bag', referenceOnlineGbp: 25 },
  ];
  const photos: PhotoCase[] = [];
  const resolved = await commonsByTitle(named.map((item) => item.title));
  for (const item of named) {
    const hit = resolved.get(item.title);
    if (!hit) {
      console.log('skip missing', item.title);
      continue;
    }
    const file = `${item.category}${path.extname(new URL(hit.url).pathname) || '.jpg'}`;
    await download(hit.url, path.join(imageDir, file));
    photos.push({
      title: item.title,
      url: hit.url,
      page: hit.page,
      licence: hit.licence,
      category: item.category,
      referenceOnlineGbp: item.referenceOnlineGbp,
      condition: 'good',
    });
  }
  await writeFile(path.join(root, 'photo-credits.json'), JSON.stringify(photos, null, 2));

  let clipHits = 0;
  let clipTried = 0;
  let clipError = '';
  const priceErrors: number[] = [];
  for (const photo of photos) {
    const file = path.join(imageDir, `${photo.category}${path.extname(new URL(photo.url).pathname) || '.jpg'}`);
    const clip = await classifyCategory(file);
    clipTried += 1;
    if (clip.error && !clipError) clipError = clip.error;
    if (clip.category === photo.category) clipHits += 1;
    console.log('CLIP', photo.category, clip.category, clip.confidence, clip.error ?? '');
    const quote = quotePrice({
      category: photo.category,
      condition: photo.condition,
      brand: '',
      ebayActiveMedianGbp: null,
      ebayCount: 0,
    });
    if (quote.onlineValueGbp != null) {
      priceErrors.push(Math.abs(quote.onlineValueGbp - photo.referenceOnlineGbp) / photo.referenceOnlineGbp);
    }
  }

  const seedCheck = seedOnlineGbp('jeans', 'good', '');
  const report = {
    brandFalsePositives: {
      before: before.rate,
      beforeCases: before.falsePositives,
      after: after.rate,
      afterCases: after.falsePositives,
      truePositivesAfter: pct(positiveHits, positives.length),
      demoShirtOcr: tshirtOcr,
      demoShirtBrand: tshirtBrand,
      note: 'Before is the old substring lexicon (a hit scored a flat 0.82). After requires the brand as its own token. The demo shirt is tshirt.jpg with no Nike label.',
    },
    ocr: {
      images: OCR_CASES.length,
      brandAccuracy: pct(brandHits, OCR_CASES.length),
      sizeAccuracy: pct(sizeHits, OCR_CASES.length),
      materialAccuracy: pct(materialHits, OCR_CASES.length),
      note: 'Synthetic printed labels, not photographs of worn labels. This is an upper bound for clean type, not for creased care labels.',
    },
    clip: {
      images: clipTried,
      categoryAccuracy: pct(clipHits, clipTried),
      error: clipError || null,
      note: 'Zero-shot Xenova/clip-vit-base-patch32 on Wikimedia photos. One photo per category. Not a Fashionpedia benchmark.',
    },
    price: {
      ebay: 'Not run. No EBAY_CLIENT_ID in this environment, so there is no sold or active price error against the market.',
      seedMedianAbsolutePercentErrorVsAuthorEstimates: median(priceErrors.map((value) => Math.round(value * 1000) / 10)),
      seedExampleJeansGoodUnbrandedGbp: seedCheck,
      note: 'Reference prices are the author estimates listed in this script, not sold comps. The error measures the seed table against those estimates. It is not marketplace accuracy.',
    },
    photos: photos.map((photo) => ({ title: photo.title, licence: photo.licence, page: photo.page, category: photo.category })),
  };
  await writeFile(path.join(root, 'results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await terminateOcr();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
