/**
 * Studio product photos for the shop floor.
 *
 * Commercial-use stack only (verified December 2026):
 * - Library: `@xenova/transformers` 2.17.2, Apache-2.0
 *   https://github.com/huggingface/transformers.js
 *   (ONNX execution via `onnxruntime-web`, MIT,
 *   https://github.com/microsoft/onnxruntime).
 * - Weights: `Xenova/modnet`, license Apache-2.0 on the model card
 *   https://huggingface.co/Xenova/modnet
 *   Upstream ZHKKKe/MODNet releases the code, pretrained models, and demos
 *   (excluding `doc/gif`) under Apache-2.0:
 *   https://github.com/ZHKKKe/MODNet
 *   The author switched the project from CC-BY-NC to Apache-2.0 in January 2022.
 *
 * Not used: `@imgly/background-removal` (AGPL-3.0) and `briaai/RMBG-1.4`
 * (CC-BY-NC-4.0, non-commercial).
 *
 * If MODNet cannot load (offline, headless, or a failed download), an on-device
 * canvas cut places the item on the studio backdrop. No extra weights. The
 * original photo is always kept for the Before view.
 */

export type StudioBackdrop = '#f6f4f0' | '#ffffff';

export type CleanMethod = 'modnet' | 'canvas-cut';

export interface CleanedPhoto {
  dataUrl: string;
  method: CleanMethod;
  backdrop: StudioBackdrop;
  note: string;
}

const MAX_EDGE = 960;

type Rgb = [number, number, number];

function dist3(a: Rgb, b: Rgb): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Foreground alpha from a border colour model. Centre-weighted so a product
 * in the middle of a back-room photo survives, and the outer rim becomes backdrop.
 */
export function foregroundAlpha(pixels: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const count = width * height;
  const alpha = new Uint8ClampedArray(count);
  if (width < 2 || height < 2) {
    alpha.fill(255);
    return alpha;
  }

  const band = Math.max(2, Math.round(Math.min(width, height) * 0.08));
  const samples: Rgb[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const border = x < band || y < band || x >= width - band || y >= height - band;
      if (!border || ((x + y) & 1) !== 0) continue;
      const i = (y * width + x) * 4;
      samples.push([pixels[i], pixels[i + 1], pixels[i + 2]]);
    }
  }
  if (samples.length === 0) {
    alpha.fill(255);
    return alpha;
  }

  let c0: Rgb = samples[0];
  let c1: Rgb = samples[Math.floor(samples.length / 2)];
  for (let iter = 0; iter < 5; iter++) {
    const sum: number[][] = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    for (const sample of samples) {
      const bucket = dist3(sample, c0) <= dist3(sample, c1) ? 0 : 1;
      sum[bucket][0] += sample[0];
      sum[bucket][1] += sample[1];
      sum[bucket][2] += sample[2];
      sum[bucket][3] += 1;
    }
    if (sum[0][3] > 0) c0 = [sum[0][0] / sum[0][3], sum[0][1] / sum[0][3], sum[0][2] / sum[0][3]];
    if (sum[1][3] > 0) c1 = [sum[1][0] / sum[1][3], sum[1][1] / sum[1][3], sum[1][2] / sum[1][3]];
  }

  const borderDist: number[] = samples.map((sample) => Math.min(dist3(sample, c0), dist3(sample, c1)));
  borderDist.sort((a, b) => a - b);
  const p80 = borderDist[Math.min(borderDist.length - 1, Math.floor(borderDist.length * 0.8))] ?? 12;
  const threshold = Math.max(20, p80 * 1.35);
  const rim = Math.max(2, Math.round(Math.min(width, height) * 0.04));
  const hard = new Uint8Array(count);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const rgb: Rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
      const d = Math.min(dist3(rgb, c0), dist3(rgb, c1));
      const nx = (x + 0.5) / width - 0.5;
      const ny = (y + 0.5) / height - 0.5;
      const radial = Math.min(1, Math.hypot(nx, ny) / 0.62);
      const boosted = d * (1 + 1.15 * (1 - radial));
      let keep = boosted > threshold;
      if ((x < rim || y < rim || x >= width - rim || y >= height - rim) && d < threshold * 2.4) {
        keep = false;
      }
      hard[y * width + x] = keep ? 1 : 0;
    }
  }

  const cleaned = new Uint8Array(hard);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      let neighbours = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          neighbours += hard[(y + dy) * width + (x + dx)];
        }
      }
      const idx = y * width + x;
      if (hard[idx] === 1 && neighbours < 3) cleaned[idx] = 0;
      else if (hard[idx] === 0 && neighbours >= 6) cleaned[idx] = 1;
    }
  }

  const radius = 2;
  const horizontal = new Float32Array(count);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let n = 0;
      for (let k = -radius; k <= radius; k++) {
        const xx = Math.min(width - 1, Math.max(0, x + k));
        sum += cleaned[y * width + xx] * 255;
        n += 1;
      }
      horizontal[y * width + x] = sum / n;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let n = 0;
      for (let k = -radius; k <= radius; k++) {
        const yy = Math.min(height - 1, Math.max(0, y + k));
        sum += horizontal[yy * width + x];
        n += 1;
      }
      alpha[y * width + x] = Math.max(0, Math.min(255, Math.round(sum / n)));
    }
  }
  return alpha;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:/i.test(src)) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('This photo cannot be cleaned in the browser. The original is unchanged.'));
    img.src = src;
  });
}

function fittedSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function compositeStudio(image: CanvasImageSource, sourceWidth: number, sourceHeight: number, alpha: Uint8ClampedArray, backdrop: StudioBackdrop): string {
  const size = fittedSize(sourceWidth, sourceHeight);
  const cut = document.createElement('canvas');
  cut.width = size.width;
  cut.height = size.height;
  const cutCtx = cut.getContext('2d');
  if (!cutCtx) throw new Error('Canvas is not available. The original photo is unchanged.');
  cutCtx.drawImage(image, 0, 0, size.width, size.height);
  const pixels = cutCtx.getImageData(0, 0, size.width, size.height);
  const usable = alpha.length === size.width * size.height ? alpha : null;
  if (!usable) throw new Error('The mask did not match the photo. The original is unchanged.');
  for (let i = 0; i < usable.length; i++) pixels.data[i * 4 + 3] = usable[i];
  cutCtx.putImageData(pixels, 0, 0);

  let minX = size.width;
  let minY = size.height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      if (usable[y * size.width + x] < 40) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }

  const out = document.createElement('canvas');
  out.width = size.width;
  out.height = size.height;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available. The original photo is unchanged.');
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, size.width, size.height);
  if (maxX > minX && maxY > minY) {
    ctx.save();
    ctx.fillStyle = 'rgba(18, 43, 30, 0.16)';
    ctx.filter = 'blur(10px)';
    const cx = (minX + maxX) / 2;
    const rx = Math.max(12, (maxX - minX) * 0.28);
    ctx.beginPath();
    ctx.ellipse(cx, maxY - 4, rx, Math.max(6, size.height * 0.02), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.drawImage(cut, 0, 0);
  return out.toDataURL('image/png');
}

export async function canvasStudioCut(src: string, backdrop: StudioBackdrop): Promise<CleanedPhoto> {
  const image = await loadImage(src);
  const size = fittedSize(image.naturalWidth || image.width, image.naturalHeight || image.height);
  const scratch = document.createElement('canvas');
  scratch.width = size.width;
  scratch.height = size.height;
  const ctx = scratch.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available. The original photo is unchanged.');
  ctx.drawImage(image, 0, 0, size.width, size.height);
  const pixels = ctx.getImageData(0, 0, size.width, size.height);
  const alpha = foregroundAlpha(pixels.data, size.width, size.height);
  const paper = backdrop === '#ffffff' ? 'white (#ffffff)' : 'paper (#f6f4f0)';
  return {
    dataUrl: compositeStudio(scratch, size.width, size.height, alpha, backdrop),
    method: 'canvas-cut',
    backdrop,
    note: `Studio backdrop ${paper}. On-device cut. Original photo kept.`,
  };
}

type MaskLike = {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
  channels?: number;
};

function maskToAlpha(mask: MaskLike, width: number, height: number): Uint8ClampedArray | null {
  if (!mask.width || !mask.height || !mask.data?.length) return null;
  const channels = mask.channels && mask.channels > 0 ? mask.channels : Math.max(1, Math.round(mask.data.length / (mask.width * mask.height)));
  const scratch = document.createElement('canvas');
  scratch.width = mask.width;
  scratch.height = mask.height;
  const ctx = scratch.getContext('2d');
  if (!ctx) return null;
  const image = ctx.createImageData(mask.width, mask.height);
  for (let i = 0; i < mask.width * mask.height; i++) {
    const value = mask.data[i * channels] ?? 0;
    image.data[i * 4] = value;
    image.data[i * 4 + 1] = value;
    image.data[i * 4 + 2] = value;
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const scaled = document.createElement('canvas');
  scaled.width = width;
  scaled.height = height;
  const scaledCtx = scaled.getContext('2d');
  if (!scaledCtx) return null;
  scaledCtx.drawImage(scratch, 0, 0, width, height);
  const read = scaledCtx.getImageData(0, 0, width, height);
  const alpha = new Uint8ClampedArray(width * height);
  let border = 0;
  let borderN = 0;
  let center = 0;
  let centerN = 0;
  const band = Math.max(2, Math.round(Math.min(width, height) * 0.08));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = read.data[(y * width + x) * 4];
      alpha[y * width + x] = value;
      const edge = x < band || y < band || x >= width - band || y >= height - band;
      if (edge) {
        border += value;
        borderN += 1;
      } else {
        center += value;
        centerN += 1;
      }
    }
  }
  const borderMean = borderN ? border / borderN : 0;
  const centerMean = centerN ? center / centerN : 0;
  if (borderMean > centerMean + 12) {
    for (let i = 0; i < alpha.length; i++) alpha[i] = 255 - alpha[i];
  }
  const mean = alpha.reduce((sum, value) => sum + value, 0) / alpha.length / 255;
  if (mean < 0.04 || mean > 0.96) return null;
  return alpha;
}

/**
 * Portrait matte via Xenova/modnet. Returns null when the model cannot run
 * so the caller keeps the on-device cut.
 */
export async function modnetStudioCut(src: string, backdrop: StudioBackdrop): Promise<CleanedPhoto | null> {
  try {
    const transformers = await import('@xenova/transformers') as unknown as {
      env?: { allowLocalModels?: boolean; useBrowserCache?: boolean };
      AutoModel?: { from_pretrained: (id: string, opts?: { quantized?: boolean }) => Promise<{ (input: { input: unknown }): Promise<{ output?: unknown }> }> };
      AutoProcessor?: { from_pretrained: (id: string) => Promise<(image: unknown) => Promise<{ pixel_values: unknown }>> };
      RawImage?: {
        fromURL: (url: string) => Promise<{ width: number; height: number }>;
        fromTensor: (tensor: unknown) => MaskLike | Promise<MaskLike>;
      };
      pipeline?: (task: string, model: string) => Promise<(input: string) => Promise<unknown>>;
    };
    if (transformers.env) {
      transformers.env.allowLocalModels = false;
      transformers.env.useBrowserCache = true;
    }

    const image = await loadImage(src);
    const size = fittedSize(image.naturalWidth || image.width, image.naturalHeight || image.height);
    let mask: MaskLike | null = null;

    if (typeof transformers.pipeline === 'function') {
      try {
        const segmenter = await transformers.pipeline('background-removal', 'Xenova/modnet');
        const output = await segmenter(src);
        const first = Array.isArray(output) ? output[0] as { mask?: MaskLike; data?: Uint8Array; width?: number; height?: number } : null;
        if (first?.mask) mask = first.mask;
        else if (first?.data && first.width && first.height) mask = { data: first.data, width: first.width, height: first.height };
      } catch {
        mask = null;
      }
    }

    if (!mask && transformers.AutoModel && transformers.AutoProcessor && transformers.RawImage) {
      const model = await transformers.AutoModel.from_pretrained('Xenova/modnet', { quantized: false });
      const processor = await transformers.AutoProcessor.from_pretrained('Xenova/modnet');
      const raw = await transformers.RawImage.fromURL(src);
      const { pixel_values: input } = await processor(raw);
      const result = await model({ input });
      const tensor = Array.isArray(result.output) ? result.output[0] as { mul?: (n: number) => { to: (type: string) => unknown } } : null;
      const scaled = tensor?.mul ? tensor.mul(255).to('uint8') : tensor;
      if (scaled) mask = await Promise.resolve(transformers.RawImage.fromTensor(scaled));
    }

    if (!mask) return null;
    const alpha = maskToAlpha(mask, size.width, size.height);
    if (!alpha) return null;
    const paper = backdrop === '#ffffff' ? 'white (#ffffff)' : 'paper (#f6f4f0)';
    return {
      dataUrl: compositeStudio(image, image.naturalWidth || image.width, image.naturalHeight || image.height, alpha, backdrop),
      method: 'modnet',
      backdrop,
      note: `Studio backdrop ${paper}. MODNet matte (Apache-2.0). Original photo kept.`,
    };
  } catch {
    return null;
  }
}
