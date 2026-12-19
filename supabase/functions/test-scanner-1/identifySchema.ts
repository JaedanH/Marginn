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
    "material",
    "gender",
    "size_label",
    "condition_grade",
    "style",
    "category",
    "era",
    "sub_brand",
    "search_query",
    "visible_text",
    "item_type_bucket",
    "trend_score",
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
    item_type_bucket: { type: "string" },
    trend_score: { type: "number" },
  },
} as const;

export const IDENTIFY_PROMPT = `Identify the item in the photo for a UK resale price search.
Read every visible word: logos, stamps, neck labels, care labels, base marks, swing tags.
brand_name is only the brand (Le Creuset, Next, Nike). Never put the item type in brand_name.
If the brand is not readable, use Unknown and brand_confidence below 0.4.
item_type is a common UK resale category name: dress, top, t-shirt, shirt, blouse, jumper, hoodie, jacket, coat, jeans, trousers, skirt, trainers, boots, bag, casserole dish, mug, plate. 
A striped sleeveless dress is a dress, not a nightdress. A cable-knit sleeveless top is a top or jumper, not a waistcoat, unless it is clearly a waistcoat.
search_query must start with the brand when known, then the model or line number, then the item type. Never return a single generic word such as Pocket, Coat, or porcelain.
condition_grade is one of LIKE_NEW, GOOD, LIGHT_WEAR, FADED, CRACKED_LOGO, STAINS, HEAVY_WEAR.
item_type_bucket is HIGH, MED, or LOW.
visible_text is the raw words you can read.
Return JSON only.`;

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
