/** Server-side downscale so a 1600px upload does not blow the identify timeout. */

import type { ValidatedScanImage } from "./_shared/imageValidation.ts";

export function jpegLongEdge(bytes: Uint8Array): number | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = bytes[i + 1]!;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = (bytes[i + 5]! << 8) | bytes[i + 6]!;
      const width = (bytes[i + 7]! << 8) | bytes[i + 8]!;
      return Math.max(width, height);
    }
    const size = (bytes[i + 2]! << 8) | bytes[i + 3]!;
    if (size < 2) return null;
    i += 2 + size;
  }
  return null;
}

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function downscaleScanImage(
  image: ValidatedScanImage,
  maxLongEdge: number,
): Promise<ValidatedScanImage> {
  try {
    const bytes = decodeBase64(image.cleanBase64);
    const longEdge = image.mimeType === "image/jpeg" ? jpegLongEdge(bytes) : null;
    if (longEdge != null && longEdge <= maxLongEdge) return image;

    const { Image } = await import("https://deno.land/x/imagescript@1.3.0/mod.ts");
    const decoded = await Image.decode(bytes);
    const current = Math.max(decoded.width, decoded.height);
    if (current <= maxLongEdge) return image;
    const scale = maxLongEdge / current;
    decoded.resize(
      Math.max(1, Math.round(decoded.width * scale)),
      Math.max(1, Math.round(decoded.height * scale)),
    );
    const jpeg = await decoded.encodeJPEG(78);
    return {
      cleanBase64: encodeBase64(jpeg),
      mimeType: "image/jpeg",
      decodedByteLength: jpeg.byteLength,
    };
  } catch (err) {
    console.warn("downscale skipped:", err instanceof Error ? err.message : "unknown");
    return image;
  }
}
