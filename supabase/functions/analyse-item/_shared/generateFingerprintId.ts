/** Edge mirror of `src/lib/generateFingerprintId.ts` — keep in sync. */

export const BRAND_PREFIXES: Record<string, string> = {
  Supreme: "SUP",
  Nike: "NIK",
  Adidas: "ADI",
  Reebok: "RBK",
  "Ralph Lauren": "RLH",
  "Stone Island": "STI",
  "The North Face": "TNF",
  Barbour: "BAR",
  Burberry: "BUR",
  Gucci: "GUC",
  "Louis Vuitton": "LVT",
  Palace: "PAL",
  "Off-White": "OFW",
  Corteiz: "CTZ",
  "Tommy Hilfiger": "TMH",
  "Fred Perry": "FRP",
  Lacoste: "LAC",
  "Hugo Boss": "HUG",
  "CP Company": "CPC",
  Levis: "LEV",
  Carhartt: "CAR",
  Stussy: "STU",
  Champion: "CHP",
  Fila: "FIL",
  Ellesse: "ELS",
  Kappa: "KAP",
  Umbro: "UMB",
  "Sergio Tacchini": "SRT",
  "Paul Smith": "PLS",
  "Ted Baker": "TDB",
};

const FINGERPRINT_ID_RE = /^[A-Z0-9]{3}-[A-Z0-9]{6}$/;

function resolveBrandPrefix(brand: string): string {
  const trimmed = brand.trim();
  if (!trimmed) return "UNK";

  const mapped = BRAND_PREFIXES[trimmed];
  if (mapped) return mapped;

  const lower = trimmed.toLowerCase();
  for (const [key, value] of Object.entries(BRAND_PREFIXES)) {
    if (key.toLowerCase() === lower) return value;
  }

  const letters = trimmed.replace(/[^a-zA-Z]/g, "").toUpperCase();
  if (letters.length >= 3) return letters.slice(0, 3);
  return (letters + "XXX").slice(0, 3);
}

function deterministicItemHash(itemType: string, colour: string, condition: string): string {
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
  return hash;
}

export function generateFingerprintId(
  brand: string,
  itemType: string,
  colour: string,
  condition: string,
): string {
  const prefix = resolveBrandPrefix(brand);
  const hash = deterministicItemHash(itemType, colour, condition);
  return `${prefix}-${hash}`;
}

export function parseFingerprintId(id: string): { brandPrefix: string; itemHash: string } {
  const [brandPrefix = "", itemHash = ""] = id.trim().toUpperCase().split("-");
  return { brandPrefix, itemHash };
}

export function isValidFingerprintId(id: string): boolean {
  const normalized = id.trim().toUpperCase();
  return normalized.length === 10 && FINGERPRINT_ID_RE.test(normalized);
}

export function itemFingerprintFromAi(ai: Record<string, unknown>, brandName: string): string {
  return generateFingerprintId(
    brandName,
    String(ai.item_type ?? ""),
    String(ai.colour ?? ai.color ?? ""),
    String(ai.condition_grade ?? "GOOD"),
  );
}
