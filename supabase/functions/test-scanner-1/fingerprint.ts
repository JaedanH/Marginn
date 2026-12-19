/** Short item id, same shape as analyse-item (XXX-XXXXXX). */

const BRAND_PREFIXES: Record<string, string> = {
  Supreme: "SUP",
  Nike: "NIK",
  Adidas: "ADI",
  Barbour: "BAR",
  "Levi's": "LEV",
  Levis: "LEV",
  "Le Creuset": "LEC",
  Next: "NXT",
};

function prefixFor(brand: string): string {
  const trimmed = brand.trim();
  if (!trimmed) return "UNK";
  if (BRAND_PREFIXES[trimmed]) return BRAND_PREFIXES[trimmed]!;
  const letters = trimmed.replace(/[^a-zA-Z]/g, "").toUpperCase();
  if (letters.length >= 3) return letters.slice(0, 3);
  return (letters + "XXX").slice(0, 3);
}

export function fastFingerprintId(
  brand: string,
  itemType: string,
  colour: string,
  condition: string,
): string {
  const combined = `${itemType}${colour}${condition}`.toUpperCase().replace(/\s+/g, "");
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let h = 2166136261;
  for (let i = 0; i < combined.length; i++) {
    h ^= combined.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let n = h >>> 0;
  let hash = "";
  for (let i = 0; i < 6; i++) {
    hash += alphabet[n % 36];
    const ch = combined.charCodeAt(i % Math.max(combined.length, 1)) || 0;
    n = (Math.imul(n, 2654435761) ^ ch) >>> 0;
  }
  return `${prefixFor(brand)}-${hash}`;
}
