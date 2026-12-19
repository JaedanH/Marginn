/** Strict JSON schema for the single multimodal identification call. */

export const IDENTIFY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["t", "b", "c", "u", "p", "k"],
  properties: {
    t: { type: "string" },
    b: { type: "string" },
    c: { type: "number" },
    u: { type: "string" },
    p: { type: "string" },
    k: { type: "string" },
  },
} as const;

/** v9 identify prompt. item_type is free text, including tools and kitchenware. */
export const IDENTIFY_PROMPT = `UK resale photo ID. Read the label and logo.
brand_name is only a brand you can see. Otherwise Unknown and brand_confidence below 0.4.
item_type is the specific item, such as polo shirt, jacket, drill, casserole dish, bottle, or handbag.
product_line is the model or line if visible, else empty.
item_type_bucket is HIGH, MED, or LOW.`;

/** Earlier longer prompt, kept so an offline bench can compare identify latency. */
export const IDENTIFY_PROMPT_V2 = `Identify the item in the photo for a UK resale price search.
Read every visible word: logos, stamps, neck labels, care labels, base marks, swing tags.
brand_name is only the brand (Le Creuset, Next, Nike). Never put the item type in brand_name.
If the brand is not readable, use Unknown and brand_confidence below 0.4.
item_type is a common UK resale category name: dress, top, t-shirt, shirt, blouse, jumper, hoodie, jacket, coat, jeans, trousers, skirt, trainers, boots, bag, casserole dish, mug, plate.
item_type_bucket must be one of: HIGH, MED, LOW.
visible_text is every word you can read on the item.`;

export { parseIdentifyPayload as parseIdentifyJson } from "./identifyStream.ts";

/** Expand the short identify keys used to keep the tool output small. */
export function expandIdentifyKeys(raw: Record<string, unknown>): Record<string, unknown> {
  return {
    ...raw,
    brand_name: raw.brand_name ?? raw.b ?? "",
    brand_confidence: raw.brand_confidence ?? raw.c ?? 0,
    product_line: raw.product_line ?? raw.p ?? "",
    item_type: raw.item_type ?? raw.t ?? "",
    colour: raw.colour ?? raw.k ?? "",
    item_type_bucket: raw.item_type_bucket ?? raw.u ?? "",
  };
}

/** A cut-off or empty item type is not a usable identify result. */
export function identifyHasItemType(raw: Record<string, unknown> | null | undefined): boolean {
  const type = String(raw?.item_type ?? raw?.t ?? "").trim().toLowerCase();
  return Boolean(type) && type !== "item" && type !== "clothing";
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
