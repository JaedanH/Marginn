/**
 * Offline identify-latency bench for Test Scanner 1 prompt variants.
 *
 *   ANTHROPIC_API_KEY=... SCAN_BENCH_IMAGE=./item.jpg \
 *     node --experimental-strip-types tools/bench-identify-prompt.ts
 *
 * Compares the live short prompt with the earlier longer prompt.
 * Skips when the Anthropic key or image is missing.
 */
import { readFile } from "node:fs/promises";
import { IDENTIFY_PROMPT, IDENTIFY_PROMPT_V2 } from "../supabase/functions/test-scanner-1/identifySchema.ts";

const key = (process.env.ANTHROPIC_API_KEY ?? "").trim();
const imagePath = (process.env.SCAN_BENCH_IMAGE ?? "").trim();
const model = (process.env.TEST_SCANNER_MODEL ?? "claude-haiku-5-5").trim();
const runs = Math.max(1, Number(process.env.SCAN_BENCH_RUNS ?? 3) || 3);

if (!key || !imagePath) {
  console.log("Skip: set ANTHROPIC_API_KEY and SCAN_BENCH_IMAGE to benchmark prompt variants.");
  process.exit(0);
}

const bytes = await readFile(imagePath);
const image = bytes.toString("base64");
const media = imagePath.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";

async function once(prompt: string): Promise<number> {
  const started = Date.now();
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2026-10-21",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: 200,
      thinking: { type: "disabled" },
      system: prompt,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: media, data: image } },
          { type: "text", text: "Identify this item." },
        ],
      }],
    }),
  });
  if (!res.ok) throw new Error(`identify ${res.status}`);
  await res.text();
  return Date.now() - started;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

for (const [name, prompt] of [["v4", IDENTIFY_PROMPT], ["v2", IDENTIFY_PROMPT_V2]] as const) {
  const times: number[] = [];
  for (let i = 0; i < runs; i++) times.push(await once(prompt));
  console.log(JSON.stringify({ prompt: name, runs, median_ms: median(times), times }));
}
