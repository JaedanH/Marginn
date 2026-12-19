/**
 * Brand normalisation against the brands catalogue plus a short UK resale alias list.
 * OCR / logo text can recover a brand the vision model only guessed.
 */

export interface BrandCatalogueRow {
  brand_name: string;
}

/** Catalogue brands that are also ordinary words. OCR may use them only when the model agrees. */
export const AMBIGUOUS_OCR_BRANDS = new Set(["animal"]);

/** Aliases that vision often shortens or drops. Keys are lowercase. */
export const BRAND_ALIASES: Record<string, string> = {
  "le creuset": "Le Creuset",
  lecreuset: "Le Creuset",
  creuset: "Le Creuset",
  next: "Next",
  "next uk": "Next",
  barbour: "Barbour",
  "levi's": "Levi's",
  levis: "Levi's",
  "levis strauss": "Levi's",
  nike: "Nike",
  adidas: "Adidas",
  "dr martens": "Dr Martens",
  "dr. martens": "Dr Martens",
  drmartens: "Dr Martens",
  "the north face": "The North Face",
  northface: "The North Face",
  "ralph lauren": "Ralph Lauren",
  "stone island": "Stone Island",
  carhartt: "Carhartt",
  champion: "Champion",
  "george": "George",
  "george at asda": "George",
  asda: "George",
  "levi strauss": "Levi's",
  "levi strauss co": "Levi's",
  "levi strauss & co": "Levi's",
  "levi strauss and co": "Levi's",
  "ralph lauren corporation": "Ralph Lauren",
  makita: "Makita",
  "makita corporation": "Makita",
  zara: "Zara",
  pyrex: "Pyrex",
  denby: "Denby",
  primark: "Primark",
  "polo ralph lauren": "Ralph Lauren",
  "polo ralph": "Ralph Lauren",
  "paul costelloe": "Paul Costelloe",
  costelloe: "Paul Costelloe",
  radley: "Radley",
  "radley london": "Radley",
  stanley: "Stanley",
  "marks and spencer": "Marks & Spencer",
  "m&s": "Marks & Spencer",
  asos: "ASOS",
  "river island": "River Island",
  "new look": "New Look",
  "dorothy perkins": "Dorothy Perkins",
  monsoon: "Monsoon",
  "fat face": "Fat Face",
  "jack wills": "Jack Wills",
  "ted baker": "Ted Baker",
  "karen millen": "Karen Millen",
  reiss: "Reiss",
  "hobbs": "Hobbs",
  "whistles": "Whistles",
  "joules": "Joules",
  "crew clothing": "Crew Clothing",
  "white stuff": "White Stuff",
  "seasalt": "Seasalt",
  "seasalt cornwall": "Seasalt",
  "mountain warehouse": "Mountain Warehouse",
  "regatta": "Regatta",
  "trespass": "Trespass",
  "superdry": "Superdry",
  "hollister": "Hollister",
  "abercrombie": "Abercrombie & Fitch",
  "tommy hilfiger": "Tommy Hilfiger",
  "calvin klein": "Calvin Klein",
  "hugo boss": "Hugo Boss",
  boss: "Hugo Boss",
  "lacoste": "Lacoste",
  "fred perry": "Fred Perry",
  "lyle and scott": "Lyle & Scott",
  "barbour international": "Barbour",
  "hunter": "Hunter",
  "ugg": "UGG",
  "clarks": "Clarks",
  "timberland": "Timberland",
  "vans": "Vans",
  "converse": "Converse",
  "puma": "Puma",
  "reebok": "Reebok",
  "under armour": "Under Armour",
  "lululemon": "Lululemon",
  "gymshark": "Gymshark",
};

const LEGAL_SUFFIX =
  /\b(?:incorporated|inc|ltd|limited|llc|plc|corporation|corp|company|co)\b\.?/gi;

export function stripLegalName(raw: string): string {
  return raw
    .replace(/&/g, " ")
    .replace(LEGAL_SUFFIX, " ")
    .replace(/[^a-zA-Z0-9'+\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function compact(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function canonicalBrand(
  raw: string,
  catalogue: readonly BrandCatalogueRow[] = [],
): string {
  const trimmed = stripLegalName(raw) || raw.trim().replace(/\s+/g, " ");
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (BRAND_ALIASES[lower]) return BRAND_ALIASES[lower]!;
  const rawLower = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (BRAND_ALIASES[rawLower]) return BRAND_ALIASES[rawLower]!;

  for (const row of catalogue) {
    const name = String(row.brand_name ?? "").trim();
    if (!name) continue;
    if (name.toLowerCase() === lower) return name;
  }

  const compactRaw = compact(trimmed);
  if (compactRaw.length >= 4) {
    for (const [alias, canonical] of Object.entries(BRAND_ALIASES)) {
      if (compact(alias) === compactRaw) return canonical;
    }
    for (const row of catalogue) {
      const name = String(row.brand_name ?? "").trim();
      if (name && compact(name) === compactRaw) return name;
    }
  }
  return trimmed;
}

/** True when the name is a catalogue brand or a known alias. */
export function isKnownBrand(raw: string, catalogue: readonly BrandCatalogueRow[] = []): boolean {
  const canonical = canonicalBrand(raw, catalogue);
  if (!canonical) return false;
  const lower = canonical.toLowerCase();
  if (Object.values(BRAND_ALIASES).some((name) => name.toLowerCase() === lower)) return true;
  if (BRAND_ALIASES[raw.trim().toLowerCase()]) return true;
  return catalogue.some((row) => String(row.brand_name ?? "").trim().toLowerCase() === lower);
}

/**
 * Find the longest catalogue / alias brand that appears as a whole phrase in OCR text.
 * Short tokens such as "Next" only match when they are a separate word.
 */
export function brandFromOcrText(
  ocrText: string,
  catalogue: readonly BrandCatalogueRow[] = [],
): { brand: string; confidence: number } {
  const hay = ` ${ocrText.toLowerCase().replace(/[^a-z0-9'+\s]/g, " ")} `.replace(/\s+/g, " ");
  if (hay.trim().length < 2) return { brand: "", confidence: 0 };

  const candidates: string[] = [];
  for (const row of catalogue) {
    const name = String(row.brand_name ?? "").trim();
    if (name) candidates.push(name);
  }
  for (const canonical of Object.values(BRAND_ALIASES)) candidates.push(canonical);
  for (const alias of Object.keys(BRAND_ALIASES)) candidates.push(alias);

  let best = "";
  for (const candidate of candidates) {
    const needle = candidate.toLowerCase().trim();
    if (needle.length < 3) continue;
    const phrase = ` ${needle} `;
    const compactNeedle = needle.replace(/[^a-z0-9]+/g, "");
    const compactHay = hay.replace(/[^a-z0-9]+/g, "");
    const compactHit = compactNeedle.length >= 4 && compactHay.includes(compactNeedle);
    if (!hay.includes(phrase) && !hay.includes(` ${needle.replace(/'/g, "")} `) && !compactHit) continue;
    if (needle.length > best.length) best = candidate;
  }
  if (!best) return { brand: "", confidence: 0 };
  const brand = preferVisibleBrand(ocrText, canonicalBrand(best, catalogue), catalogue);
  const confidence = brand.length >= 8 ? 0.92 : 0.84;
  return { brand, confidence };
}

export function mergeBrandEvidence(input: {
  modelBrand: string;
  modelConfidence: number;
  ocrBrand: string;
  ocrConfidence: number;
  logoBrand: string;
  logoConfidence: number;
  catalogue?: readonly BrandCatalogueRow[];
}): { brand: string; confidence: number; source: "logo" | "ocr" | "model" | "none" } {
  const catalogue = input.catalogue ?? [];
  const logoRaw = canonicalBrand(stripLegalName(input.logoBrand) || input.logoBrand, catalogue);
  const ocrRaw = canonicalBrand(input.ocrBrand, catalogue);
  const model = canonicalBrand(input.modelBrand, catalogue);
  const modelKnown = Boolean(model) && model.toLowerCase() !== "unknown";

  const acceptCue = (brand: string, confidence: number, minConfidence: number): boolean => {
    if (!brand || confidence < minConfidence) return false;
    if (!isKnownBrand(brand, catalogue)) return false;
    const agrees = modelKnown && model.toLowerCase() === brand.toLowerCase();
    if (AMBIGUOUS_OCR_BRANDS.has(brand.toLowerCase()) && !agrees) return false;
    return true;
  };

  if (acceptCue(ocrRaw, input.ocrConfidence, 0.8)) {
    const modelAgrees = modelKnown && model.toLowerCase() === ocrRaw.toLowerCase();
    return {
      brand: ocrRaw,
      confidence: modelAgrees ? Math.max(input.modelConfidence, input.ocrConfidence) : input.ocrConfidence,
      source: "ocr",
    };
  }
  if (acceptCue(logoRaw, input.logoConfidence, 0.7)) {
    return { brand: logoRaw, confidence: Math.max(input.logoConfidence, 0.86), source: "logo" };
  }
  // v4 kept any named model brand. 0.85 dropped correct first-pass brands whose
  // confidence sat in the mid range. 0.55 keeps those and still drops a weak guess.
  if (modelKnown && input.modelConfidence >= MODEL_BRAND_MIN_CONFIDENCE) {
    return { brand: model, confidence: input.modelConfidence, source: "model" };
  }
  return { brand: "", confidence: 0, source: "none" };
}

/** Model-only brands at or above this confidence are returned on the first result. */
export const MODEL_BRAND_MIN_CONFIDENCE = 0.55;

/** High confidence skips the second pass. Mid and low confidence, and Unknown, do not. */
export const HIGH_BRAND_CONFIDENCE = 0.85;

export function shouldRefineBrand(brand: string, confidence: number): boolean {
  const name = brand.trim().toLowerCase();
  if (!name || name === "unknown" || name === "unbranded" || name === "none") return true;
  return confidence < HIGH_BRAND_CONFIDENCE;
}

/**
 * A second pass may fill an Unknown brand, or replace a named brand with a
 * different named brand at higher confidence. It must never blank a brand.
 */
export function applyRefineBrand(input: {
  currentBrand: string;
  currentConfidence: number;
  nextBrand: string;
  nextConfidence: number;
}): { brand: string; confidence: number; changed: boolean } {
  const current = input.currentBrand.trim();
  const next = input.nextBrand.trim();
  const currentNamed = Boolean(current) && !["unknown", "unbranded", "none"].includes(current.toLowerCase());
  const nextNamed = Boolean(next) && !["unknown", "unbranded", "none"].includes(next.toLowerCase());
  if (!nextNamed) {
    return { brand: currentNamed ? current : "Unknown", confidence: input.currentConfidence, changed: false };
  }
  if (!currentNamed) {
    return { brand: next, confidence: input.nextConfidence, changed: true };
  }
  if (next.toLowerCase() !== current.toLowerCase() && input.nextConfidence > input.currentConfidence) {
    return { brand: next, confidence: input.nextConfidence, changed: true };
  }
  return { brand: current, confidence: input.currentConfidence, changed: false };
}

/** Prefer a longer visible brand when OCR also hits a shorter neighbour such as Next beside George. */
export function preferVisibleBrand(ocrText: string, chosen: string, catalogue: readonly BrandCatalogueRow[] = []): string {
  const hay = ` ${ocrText.toLowerCase().replace(/[^a-z0-9'+\s]/g, " ")} `;
  const chosenLower = chosen.toLowerCase();
  if (chosenLower === "next" && (hay.includes(" george ") || hay.includes(" asda "))) return "George";
  if (chosenLower === "radley" && hay.includes(" costelloe ")) return "Paul Costelloe";
  void catalogue;
  return chosen;
}
