/**
 * Google Cloud Vision WEB_DETECTION — scan photo identification + optional comp-image hints.
 */
import { googleVisionKey } from "./edgeSecrets.ts";

const VISION_ANNOTATE_URL = "https://vision.googleapis.com/v1/images:annotate";
const SCAN_TIMEOUT_MS = 8_000;
const URL_TIMEOUT_MS = 8_000;
const MAX_URL_IMAGES = 3;

/** Normalized 0–1; below this identification falls back to Claude Vision. */
export const GOOGLE_VISION_ID_MIN_CONFIDENCE = 0.7;

const GENERIC_TERMS = new Set([
  "clothing", "apparel", "fashion", "product", "shoe", "shoes", "footwear",
  "jacket", "coat", "shirt", "top", "trousers", "pants", "jeans", "dress", "bag",
  "accessory", "accessories", "sportswear", "streetwear", "vintage", "used",
  "pre owned", "pre-owned",
]);

export interface GoogleVisionProductIdentification {
  bestGuessLabel: string | null;
  confidence: number;
  webEntities: Array<{ description: string; score: number }>;
  fullMatchingImages: string[];
  partialMatchingImages: string[];
  available: boolean;
}

export interface WebDetectionResult {
  optimizedSearchQuery: string | null;
  confidence: number;
  source: "best_guess" | "web_entity" | null;
  debug_labels: string[];
}

interface VisionWebEntity {
  description?: string;
  score?: number;
}

interface VisionBestGuess {
  label?: string;
}

interface VisionWebImage {
  url?: string;
}

interface ParsedWebDetection {
  bestGuess: string | null;
  entities: Array<{ description: string; score: number }>;
  fullMatchingImages: string[];
  partialMatchingImages: string[];
}

function isGenericLabel(label: string): boolean {
  const n = label.toLowerCase().replace(/\s+/g, " ").trim();
  if (!n || n.length < 4) return true;
  if (GENERIC_TERMS.has(n)) return true;
  return false;
}

function scoreIdentificationConfidence(
  bestGuess: string | null,
  entities: Array<{ description: string; score: number }>,
): number {
  if (!bestGuess || isGenericLabel(bestGuess)) {
    const top = entities[0]?.score ?? 0;
    return top >= 0.7 ? top * 0.85 : 0;
  }
  const topEntity = entities[0]?.score ?? 0;
  let conf = 0.58;
  if (bestGuess.length >= 12) conf += 0.06;
  if (bestGuess.length >= 20) conf += 0.06;
  if (topEntity >= 0.45) conf = Math.max(conf, 0.45 + topEntity * 0.45);
  if (topEntity >= 0.65) conf = Math.max(conf, topEntity);
  return Math.min(1, Math.round(conf * 1000) / 1000);
}

function parseWebDetectionResponse(json: unknown): ParsedWebDetection | null {
  if (!json || typeof json !== "object") return null;
  const responses = (json as { responses?: unknown[] }).responses;
  if (!Array.isArray(responses) || responses.length === 0) return null;

  const row = responses[0];
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  if (r.error) {
    console.warn("[Pipeline] Google Vision item error", JSON.stringify(r.error).slice(0, 200));
    return null;
  }

  const web = r.webDetection as Record<string, unknown> | undefined;
  if (!web) return null;

  const bestGuessRaw = web.bestGuessLabels as VisionBestGuess[] | undefined;
  const bestGuess =
    Array.isArray(bestGuessRaw) && bestGuessRaw[0]?.label
      ? String(bestGuessRaw[0].label).trim()
      : null;

  const entitiesRaw = web.webEntities as VisionWebEntity[] | undefined;
  const entities = Array.isArray(entitiesRaw)
    ? entitiesRaw
        .map((e) => ({
          description: String(e.description ?? "").trim(),
          score: typeof e.score === "number" ? e.score : 0,
        }))
        .filter((e) => e.description.length > 0)
        .sort((a, b) => b.score - a.score)
    : [];

  const fullRaw = web.fullMatchingImages as VisionWebImage[] | undefined;
  const partialRaw = web.partialMatchingImages as VisionWebImage[] | undefined;
  const fullMatchingImages = Array.isArray(fullRaw)
    ? fullRaw.map((i) => String(i.url ?? "").trim()).filter((u) => u.startsWith("http"))
    : [];
  const partialMatchingImages = Array.isArray(partialRaw)
    ? partialRaw.map((i) => String(i.url ?? "").trim()).filter((u) => u.startsWith("http"))
    : [];

  return { bestGuess, entities, fullMatchingImages, partialMatchingImages };
}

async function callVisionApi(body: unknown, timeoutMs: number): Promise<unknown | null> {
  const key = googleVisionKey();
  if (!key) {
    console.warn("[Pipeline] GOOGLE_VISION_API_KEY missing — skip Google Vision");
    return null;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(`${VISION_ANNOTATE_URL}?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.warn("[Pipeline] Google Vision HTTP", res.status, "body_len", errText.length);
      return null;
    }
    return await res.json();
  } catch (e) {
    console.warn(
      "[Pipeline] Google Vision request failed",
      e instanceof Error ? e.message : "unknown",
    );
    return null;
  }
}

/** Step 2 — WEB_DETECTION on the scan photo (base64). */
export async function webDetectProductFromScanBase64(
  cleanBase64: string,
  mimeType = "image/jpeg",
): Promise<GoogleVisionProductIdentification> {
  const empty: GoogleVisionProductIdentification = {
    bestGuessLabel: null,
    confidence: 0,
    webEntities: [],
    fullMatchingImages: [],
    partialMatchingImages: [],
    available: false,
  };

  if (!cleanBase64?.trim()) return empty;
  void mimeType;

  const json = await callVisionApi(
    {
      requests: [{
        image: { content: cleanBase64 },
        features: [{ type: "WEB_DETECTION", maxResults: 10 }],
      }],
    },
    SCAN_TIMEOUT_MS,
  );

  const parsed = json ? parseWebDetectionResponse(json) : null;
  if (!parsed) return empty;

  const confidence = scoreIdentificationConfidence(parsed.bestGuess, parsed.entities);
  return {
    bestGuessLabel: parsed.bestGuess,
    confidence,
    webEntities: parsed.entities,
    fullMatchingImages: parsed.fullMatchingImages,
    partialMatchingImages: parsed.partialMatchingImages,
    available: true,
  };
}

/** Legacy helper — comp listing image URLs. */
export async function webDetectProductQueryFromImageUrls(
  imageUrls: string[],
): Promise<WebDetectionResult> {
  const urls = [...new Set(imageUrls.map((u) => String(u ?? "").trim()).filter((u) => u.startsWith("http")))]
    .slice(0, MAX_URL_IMAGES);
  if (urls.length === 0) {
    return { optimizedSearchQuery: null, confidence: 0, source: null, debug_labels: [] };
  }

  const json = await callVisionApi(
    {
      requests: urls.map((imageUri) => ({
        image: { source: { imageUri } },
        features: [{ type: "WEB_DETECTION", maxResults: 10 }],
      })),
    },
    URL_TIMEOUT_MS,
  );

  if (!json) {
    return { optimizedSearchQuery: null, confidence: 0, source: null, debug_labels: [] };
  }

  const responses = (json as { responses?: unknown[] }).responses ?? [];
  let bestGuess: string | null = null;
  let bestConf = 0;
  const debug_labels: string[] = [];

  for (const row of responses) {
    if (!row || typeof row !== "object") continue;
    const parsed = parseWebDetectionResponse({ responses: [row] });
    if (!parsed?.bestGuess) continue;
    debug_labels.push(parsed.bestGuess);
    const conf = scoreIdentificationConfidence(parsed.bestGuess, parsed.entities);
    if (conf > bestConf) {
      bestConf = conf;
      bestGuess = parsed.bestGuess;
    }
  }

  if (!bestGuess || bestConf < 0.5) {
    return { optimizedSearchQuery: null, confidence: bestConf, source: null, debug_labels };
  }
  return {
    optimizedSearchQuery: bestGuess,
    confidence: bestConf,
    source: "best_guess",
    debug_labels,
  };
}
