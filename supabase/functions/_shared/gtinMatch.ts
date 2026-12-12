/**
 * Exact GTIN comparison for catalogue lookups.
 * UPC-A (12) and EAN-13 are the same code when the EAN is the UPC with one leading 0.
 * GTIN-14 with an indicator of 0 is the same code with one more leading 0.
 * Any other difference, including a shared suffix, is not a match.
 */

export function barcodeDigits(raw: string): string {
  return raw.replace(/\D/g, "");
}

/** Equivalent writings of one barcode. Empty when the input has no digits. */
export function gtinForms(raw: string): string[] {
  const digits = barcodeDigits(raw);
  if (!digits) return [];
  const forms = new Set<string>([digits]);
  if (digits.length === 12) forms.add(`0${digits}`);
  if (digits.length === 13 && digits.startsWith("0")) forms.add(digits.slice(1));
  if (digits.length === 13) forms.add(`0${digits}`);
  if (digits.length === 14 && digits.startsWith("0")) {
    const ean = digits.slice(1);
    forms.add(ean);
    if (ean.startsWith("0")) forms.add(ean.slice(1));
  }
  return [...forms];
}

export function gtinsMatch(scanned: string, candidate: string): boolean {
  const left = gtinForms(scanned);
  const right = gtinForms(candidate);
  if (left.length === 0 || right.length === 0) return false;
  const wanted = new Set(left);
  return right.some((form) => wanted.has(form));
}

/**
 * Placeholder codes that catalogues sometimes store on unrelated releases.
 * 1234567890128 is one of these: MusicBrainz has it on real albums.
 * A real product code is not an all-one-digit run or a 123456789012 sequence.
 */
export function isPlaceholderGtin(raw: string): boolean {
  const digits = barcodeDigits(raw);
  if (digits.length < 8) return false;
  for (const form of gtinForms(digits)) {
    if (form === "1234567890128") return true;
    const payload = form.slice(0, -1);
    if (payload.length >= 6 && /^(\d)\1+$/.test(payload)) return true;
    if (payload.length >= 8 && isCountingRun(payload)) return true;
  }
  return false;
}

function isCountingRun(payload: string): boolean {
  if (payload.includes("123456789012")) return true;
  let up = true;
  let down = true;
  for (let i = 1; i < payload.length; i += 1) {
    const diff = Number(payload[i]) - Number(payload[i - 1]);
    if (diff !== 1) up = false;
    if (diff !== -1) down = false;
  }
  return up || down;
}

/**
 * Codes worth sending to a GTIN index.
 * A 12-digit UPC-A is searched as its 13-digit EAN first. EBAY_GB listings
 * almost always store that leading-zero form, and the bare UPC search often
 * returns rows with no GTIN at all.
 */
export function gtinSearchForms(raw: string): string[] {
  const digits = barcodeDigits(raw);
  if (!digits) return [];
  if (digits.length === 12) return [`0${digits}`, digits];
  if (digits.length === 13 && digits.startsWith("0")) return [digits, digits.slice(1)];
  return [digits];
}
