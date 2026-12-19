/**
 * Side-by-side latency and accuracy bench for analyse-item and Test Scanner 1 (test-scanner-1).
 *
 *   SCAN_BENCH_JWT=... SCAN_BENCH_URL=https://<ref>.supabase.co SCAN_BENCH_ANON=... \
 *     node --experimental-strip-types tools/bench-scanner.ts ./photos ./labels.json
 *
 * labels.json: { "dish.jpg": { "brand": "Le Creuset", "queryIncludes": ["casserole"] } }
 *
 * Both calls send bypass_cache and dry_run. analyse-item honours dry_run only with a
 * service-role bearer, so set SCAN_BENCH_SERVICE_ROLE to avoid writing classic scans.
 * Test Scanner 1 accepts dry_run with a user JWT.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

interface Label {
  brand?: string;
  queryIncludes?: string[];
}

interface Sample {
  file: string;
  ms: number;
  brand: string;
  query: string;
  cached: boolean;
  ok: boolean;
  error?: string;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

function mimeFor(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
}

async function callScanner(opts: {
  base: string;
  slug: string;
  jwt: string;
  anon: string;
  imageBase64: string;
  mime: string;
}): Promise<Sample> {
  const started = Date.now();
  const res = await fetch(`${opts.base}/functions/v1/${opts.slug}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${opts.jwt}`,
      apikey: opts.anon,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      image_base64: opts.imageBase64,
      image_type: opts.mime,
      stream: false,
      bypass_cache: true,
      dry_run: true,
      buy_price: 0,
      mode: "standard",
    }),
  });
  const ms = Date.now() - started;
  const json = await res.json().catch(() => ({})) as Record<string, unknown>;
  const ai = (json.ai ?? {}) as Record<string, unknown>;
  if (!res.ok) {
    return {
      file: "",
      ms,
      brand: "",
      query: "",
      cached: false,
      ok: false,
      error: String(json.message ?? json.error ?? res.status),
    };
  }
  return {
    file: "",
    ms,
    brand: String(ai.brand_name ?? json.brand_name ?? ""),
    query: String(json.searchQuery ?? json.optimised_query ?? ""),
    cached: json.fingerprint_from_cache === true || json.identification_from_cache === true,
    ok: true,
  };
}

function summarise(name: string, rows: Sample[], labels: Record<string, Label>) {
  const okRows = rows.filter((row) => row.ok);
  const times = okRows.map((row) => row.ms);
  let brandHits = 0;
  let brandTotal = 0;
  let queryHits = 0;
  let queryTotal = 0;
  for (const row of okRows) {
    const label = labels[row.file];
    if (!label) continue;
    if (label.brand) {
      brandTotal += 1;
      if (row.brand.toLowerCase().includes(label.brand.toLowerCase())) brandHits += 1;
    }
    if (label.queryIncludes?.length) {
      queryTotal += 1;
      const q = row.query.toLowerCase();
      if (label.queryIncludes.every((part) => q.includes(part.toLowerCase()))) queryHits += 1;
    }
  }
  return {
    scanner: name,
    n: rows.length,
    ok: okRows.length,
    cached: rows.filter((row) => row.cached).length,
    median_ms: percentile(times, 50),
    p90_ms: percentile(times, 90),
    max_ms: times.length ? Math.max(...times) : 0,
    brand_accuracy: brandTotal ? Math.round((brandHits / brandTotal) * 1000) / 10 : null,
    query_accuracy: queryTotal ? Math.round((queryHits / queryTotal) * 1000) / 10 : null,
  };
}

const photoDir = process.argv[2];
const labelsPath = process.argv[3];
if (!photoDir) {
  console.error("Usage: node --experimental-strip-types tools/bench-scanner.ts <photo-folder> [labels.json]");
  process.exit(1);
}

const base = (process.env.SCAN_BENCH_URL ?? process.env.VITE_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
const anon = process.env.SCAN_BENCH_ANON ?? process.env.VITE_PUBLIC_SUPABASE_ANON_KEY ?? "";
const userJwt = process.env.SCAN_BENCH_JWT ?? "";
const serviceJwt = process.env.SCAN_BENCH_SERVICE_ROLE ?? "";
if (!base || !anon || !userJwt) {
  console.error("Set SCAN_BENCH_URL, SCAN_BENCH_ANON, and SCAN_BENCH_JWT.");
  process.exit(1);
}

const labels: Record<string, Label> = labelsPath
  ? JSON.parse(await readFile(labelsPath, "utf8")) as Record<string, Label>
  : {};

const files = (await readdir(photoDir)).filter((file) => /\.(jpe?g|png|webp)$/i.test(file)).sort();
const classic: Sample[] = [];
const fast: Sample[] = [];

for (const file of files) {
  const buf = await readFile(path.join(photoDir, file));
  const imageBase64 = buf.toString("base64");
  const mime = mimeFor(file);
  const classicJwt = serviceJwt || userJwt;
  const classicRow = await callScanner({ base, slug: "analyse-item", jwt: classicJwt, anon, imageBase64, mime });
  classicRow.file = file;
  const fastRow = await callScanner({ base, slug: "test-scanner-1", jwt: userJwt, anon, imageBase64, mime });
  fastRow.file = file;
  classic.push(classicRow);
  fast.push(fastRow);
  console.log(JSON.stringify({
    file,
    classic_ms: classicRow.ms,
    fast_ms: fastRow.ms,
    classic_brand: classicRow.brand,
    fast_brand: fastRow.brand,
    classic_query: classicRow.query,
    fast_query: fastRow.query,
    classic_error: classicRow.error,
    fast_error: fastRow.error,
  }));
}

console.log(JSON.stringify({
  classic: summarise("analyse-item", classic, labels),
  testScanner1: summarise("test-scanner-1", fast, labels),
}, null, 2));
