/** 8×8 average hash of a canvas, sent to analyse-item-fast as perceptual_hash. */

export function averageHashFromRgba(data: Uint8ClampedArray, width: number, height: number): string {
  const samples = new Array<number>(64);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const sx = Math.min(width - 1, Math.floor(((x + 0.5) * width) / 8));
      const sy = Math.min(height - 1, Math.floor(((y + 0.5) * height) / 8));
      const i = (sy * width + sx) * 4;
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      samples[y * 8 + x] = 0.299 * r + 0.587 * g + 0.114 * b;
    }
  }
  const mean = samples.reduce((sum, n) => sum + n, 0) / 64;
  let bits = 0n;
  for (const sample of samples) {
    bits <<= 1n;
    if (sample >= mean) bits |= 1n;
  }
  return bits.toString(16).padStart(16, '0');
}

export async function perceptualHashFromFile(file: File): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.drawImage(bitmap, 0, 0, 32, 32);
    bitmap.close();
    const pixels = ctx.getImageData(0, 0, 32, 32);
    return averageHashFromRgba(pixels.data, 32, 32);
  } catch {
    return null;
  }
}
