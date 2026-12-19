/** Strict JSON schema for the single multimodal identification call. */

export const IDENTIFY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "brand_name",
    "brand_confidence",
    "product_line",
    "item_type",
    "colour",
    "item_type_bucket",
  ],
  properties: {
    brand_name: { type: "string" },
    brand_confidence: { type: "number" },
    product_line: { type: "string" },
    item_type: { type: "string" },
    colour: { type: "string" },
    item_type_bucket: { type: "string", enum: ["HIGH", "MED", "LOW"] },
  },
} as const;

/** Minimum identify prompt. Brand only when the label or logo shows it. */
export const IDENTIFY_PROMPT = `UK resale photo ID. Read the label and logo.
brand_name is only a brand you can see. Otherwise Unknown and brand_confidence below 0.4.
item_type is one specific name: polo shirt, blazer dress, dress, top, t-shirt, shirt, jumper, hoodie, jacket, coat, jeans, trousers, skirt, trainers, boots, bag, casserole dish, bottle, mug, plate.
A Stanley flask is a bottle, not a drill.
product_line is the model or line if visible, else empty.
item_type_bucket must be HIGH, MED, or LOW. HIGH for premium outerwear and heritage brands, LOW for value high-street, otherwise MED.`;

/** Earlier longer prompt, kept so an offline bench can compare identify latency. */
export const IDENTIFY_PROMPT_V2 = `Identify the item in the photo for a UK resale price search.
Read every visible word: logos, stamps, neck labels, care labels, base marks, swing tags.
brand_name is only the brand (Le Creuset, Next, Nike). Never put the item type in brand_name.
If the brand is not readable, use Unknown and brand_confidence below 0.4.
item_type is a common UK resale category name: dress, top, t-shirt, shirt, blouse, jumper, hoodie, jacket, coat, jeans, trousers, skirt, trainers, boots, bag, casserole dish, mug, plate.
item_type_bucket must be one of: HIGH, MED, LOW.
visible_text is every word you can read on the item.`;

export { parseIdentifyPayload as parseIdentifyJson } from "./identifyStream.ts";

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
