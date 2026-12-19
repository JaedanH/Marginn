/** Strict JSON schema for the single multimodal identification call. */

export const IDENTIFY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "brand_name",
    "brand_confidence",
    "item_type",
    "product_line",
    "colour",
    "condition_grade",
    "search_query",
    "item_type_bucket",
    "visible_text",
  ],
  properties: {
    brand_name: { type: "string" },
    brand_confidence: { type: "number" },
    item_type: { type: "string" },
    product_line: { type: "string" },
    colour: { type: "string" },
    material: { type: "string" },
    gender: { type: "string" },
    size_label: { type: "string" },
    condition_grade: { type: "string" },
    style: { type: "string" },
    category: { type: "string" },
    era: { type: "string" },
    sub_brand: { type: "string" },
    search_query: { type: "string" },
    visible_text: { type: "string" },
    item_type_bucket: { type: "string", enum: ["HIGH", "MED", "LOW"] },
    trend_score: { type: "number" },
  },
} as const;

/** Short v3 prompt plus the bucket and single-item-type rules the save path needs. */
export const IDENTIFY_PROMPT = `UK resale photo ID. Read logos, labels, stamps, base marks.
brand_name is only the brand. Unknown if unread, confidence below 0.4.
item_type is one common resale name: dress, top, t-shirt, shirt, jumper, hoodie, jacket, coat, jeans, trousers, skirt, trainers, boots, bag, casserole dish, mug, plate. Never combine types.
A sleeveless dress is a dress. A sleeveless knit top is a top, not a waistcoat, unless it is clearly a waistcoat.
search_query starts with the brand, then model or line, then that one item type.
condition_grade: LIKE_NEW, GOOD, LIGHT_WEAR, FADED, CRACKED_LOGO, STAINS, HEAVY_WEAR.
item_type_bucket must be one of: HIGH, MED, LOW. Never put the item type in item_type_bucket.
visible_text is the words you can read.`;

/** Earlier longer prompt, kept so an offline bench can compare identify latency. */
export const IDENTIFY_PROMPT_V2 = `Identify the item in the photo for a UK resale price search.
Read every visible word: logos, stamps, neck labels, care labels, base marks, swing tags.
brand_name is only the brand (Le Creuset, Next, Nike). Never put the item type in brand_name.
If the brand is not readable, use Unknown and brand_confidence below 0.4.
item_type is a common UK resale category name: dress, top, t-shirt, shirt, blouse, jumper, hoodie, jacket, coat, jeans, trousers, skirt, trainers, boots, bag, casserole dish, mug, plate.
item_type_bucket must be one of: HIGH, MED, LOW.
visible_text is every word you can read on the item.`;

export function parseIdentifyJson(raw: string): Record<string, unknown> {
  let cleaned = raw.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first !== -1 && last > first) cleaned = cleaned.slice(first, last + 1);
  const parsed = JSON.parse(cleaned) as Record<string, unknown>;
  if (!parsed || typeof parsed !== "object") throw new Error("identify json");
  return parsed;
}

export function readModelText(payload: unknown): string {
  const content = (payload as { content?: Array<{ type?: string; text?: string }> })?.content;
  if (!Array.isArray(content)) return "";
  for (let i = content.length - 1; i >= 0; i--) {
    const block = content[i];
    if (block?.type === "text" && typeof block.text === "string" && block.text.trim()) {
      return block.text;
    }
  }
  return "";
}
