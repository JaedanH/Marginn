/** 64-bit perceptual hash helpers. The client sends the hash; the edge stores it. */

export function normalisePhash(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const hex = raw.trim().toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{16}$/.test(hex)) return null;
  return hex;
}

export function hammingDistanceHex(a: string, b: string): number {
  const left = normalisePhash(a);
  const right = normalisePhash(b);
  if (!left || !right) return 64;
  let bits = 0;
  for (let i = 0; i < 16; i++) {
    let x = parseInt(left[i]!, 16) ^ parseInt(right[i]!, 16);
    while (x) {
      bits += x & 1;
      x >>= 1;
    }
  }
  return bits;
}

/** Near-duplicate when at most 6 bits differ. Exact match is distance 0. */
export function isNearDuplicatePhash(a: string, b: string, maxDistance = 6): boolean {
  return hammingDistanceHex(a, b) <= maxDistance;
}

/**
 * Average hash from 8×8 grayscale samples (0–255).
 * Used by unit tests and mirrored by the browser encoder.
 */
export function averageHashFromGray8x8(samples: ArrayLike<number>): string {
  if (samples.length < 64) throw new Error("average hash needs 64 samples");
  let sum = 0;
  for (let i = 0; i < 64; i++) sum += Number(samples[i]) || 0;
  const mean = sum / 64;
  let bits = 0n;
  for (let i = 0; i < 64; i++) {
    bits <<= 1n;
    if ((Number(samples[i]) || 0) >= mean) bits |= 1n;
  }
  return bits.toString(16).padStart(16, "0");
}
