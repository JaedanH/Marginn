/**
 * Anthropic SSE reader for forced tool_use identification.
 * Tool input arrives as input_json_delta chunks and must be joined in order.
 */

export interface IdentifyUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface IdentifyStreamResult {
  text: string;
  ttftMs: number;
  toolInput: Record<string, unknown> | null;
  usage: IdentifyUsage;
  stopReason: string;
}

interface SseEvent {
  type?: string;
  index?: number;
  content_block?: { type?: string; input?: unknown };
  delta?: { type?: string; text?: string; partial_json?: string; stop_reason?: string };
  message?: {
    content?: Array<{ type?: string; input?: unknown; text?: string }>;
    usage?: {
      input_tokens?: number;
      output_tokens?: number;
      cache_read_input_tokens?: number;
      cache_creation_input_tokens?: number;
    };
  };
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
  };
}

export function repairIdentifyJson(raw: string): string {
  let text = raw.trim();
  if (!text) return text;
  const start = text.indexOf("{");
  if (start > 0) text = text.slice(start);

  let inString = false;
  let escape = false;
  let braces = 0;
  let brackets = 0;
  for (const ch of text) {
    if (inString) {
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === "\"") inString = false;
      continue;
    }
    if (ch === "\"") inString = true;
    else if (ch === "{") braces += 1;
    else if (ch === "}") braces -= 1;
    else if (ch === "[") brackets += 1;
    else if (ch === "]") brackets -= 1;
  }
  if (inString) text += "\"";
  text = text.replace(/,\s*$/, "");
  while (brackets > 0) {
    text += "]";
    brackets -= 1;
  }
  while (braces > 0) {
    text += "}";
    braces -= 1;
  }
  return text;
}

export function parseIdentifyPayload(raw: string): Record<string, unknown> {
  const attempts = [raw, repairIdentifyJson(raw)];
  let lastError: unknown = new Error("identify json");
  for (const attempt of attempts) {
    try {
      let cleaned = attempt.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
      const first = cleaned.indexOf("{");
      const last = cleaned.lastIndexOf("}");
      if (first !== -1 && last > first) cleaned = cleaned.slice(first, last + 1);
      const parsed = JSON.parse(cleaned) as Record<string, unknown>;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("identify json");
}

export function toolInputFromMessage(payload: unknown): Record<string, unknown> | null {
  const content = (payload as { content?: Array<{ type?: string; input?: unknown }> })?.content;
  if (!Array.isArray(content)) return null;
  for (const block of content) {
    if (block?.type === "tool_use" && block.input && typeof block.input === "object" && !Array.isArray(block.input)) {
      return block.input as Record<string, unknown>;
    }
  }
  return null;
}

/** Incremental SSE parser. Call push() for each chunk, then finish() to flush the tail. */
export function createIdentifySseParser(now: () => number = () => Date.now()) {
  const started = now();
  let raw = "";
  let text = "";
  let ttftMs = 0;
  let toolIndex: number | null = null;
  let stopped = false;
  let toolInput: Record<string, unknown> | null = null;
  let stopReason = "";
  const usage: IdentifyUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

  const noteUsage = (rawUsage: SseEvent["usage"]) => {
    if (!rawUsage) return;
    if (typeof rawUsage.input_tokens === "number") usage.inputTokens = rawUsage.input_tokens;
    if (typeof rawUsage.output_tokens === "number") usage.outputTokens = Math.max(usage.outputTokens, rawUsage.output_tokens);
    if (typeof rawUsage.cache_read_input_tokens === "number") usage.cacheReadTokens = rawUsage.cache_read_input_tokens;
    if (typeof rawUsage.cache_creation_input_tokens === "number") usage.cacheWriteTokens = rawUsage.cache_creation_input_tokens;
  };

  const notePiece = (piece: string) => {
    if (!piece) return;
    if (!ttftMs) ttftMs = now() - started;
    text += piece;
  };

  const handleLine = (line: string) => {
    const trimmed = line.replace(/\r$/, "");
    if (!trimmed.startsWith("data:")) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === "[DONE]") return;
    let event: SseEvent;
    try {
      event = JSON.parse(data) as SseEvent;
    } catch {
      return;
    }

    if (event.type === "message_start") {
      noteUsage(event.message?.usage);
      return;
    }
    if (event.type === "message_delta") {
      noteUsage(event.usage);
      if (event.delta?.stop_reason) stopReason = event.delta.stop_reason;
      return;
    }

    if (event.type === "content_block_start" && event.content_block?.type === "tool_use") {
      toolIndex = typeof event.index === "number" ? event.index : 0;
      const input = event.content_block.input;
      if (input && typeof input === "object" && !Array.isArray(input) && Object.keys(input).length > 0) {
        toolInput = input as Record<string, unknown>;
      }
      return;
    }

    if (event.type === "content_block_delta") {
      const index = typeof event.index === "number" ? event.index : 0;
      if (event.delta?.type === "input_json_delta" && (toolIndex === null || index === toolIndex)) {
        notePiece(event.delta.partial_json ?? "");
        return;
      }
      if (event.delta?.type === "text_delta" || event.delta?.text) {
        if (toolIndex === null) notePiece(event.delta.text ?? "");
      }
      return;
    }

    if (event.type === "content_block_stop") return;

    if (event.type === "message_stop") {
      stopped = true;
      const fromMessage = toolInputFromMessage(event.message);
      if (fromMessage) toolInput = fromMessage;
    }
  };

  return {
    push(chunk: string) {
      if (stopped) return;
      raw += chunk;
      const lines = raw.split("\n");
      raw = lines.pop() ?? "";
      for (const line of lines) handleLine(line);
    },
    peekText(): string {
      return text;
    },
    finish(): IdentifyStreamResult {
      raw += "";
      if (raw.trim()) handleLine(raw);
      raw = "";
      if (!toolInput && text) {
        try {
          toolInput = parseIdentifyPayload(text);
        } catch {
          toolInput = null;
        }
      }
      return { text, ttftMs, toolInput, usage, stopReason };
    },
  };
}

export function partialBrandAndType(text: string): { brand: string; itemType: string; confidence: number } | null {
  const brand = text.match(/"(?:brand_name|b)"\s*:\s*"([^"]+)"/)?.[1]?.trim() ?? "";
  const itemType = text.match(/"(?:item_type|t)"\s*:\s*"([^"]+)"/)?.[1]?.trim() ?? "";
  const confidenceRaw = text.match(/"(?:brand_confidence|c)"\s*:\s*([0-9.]+)/)?.[1] ?? "";
  const confidence = Number(confidenceRaw);
  if (!brand || !itemType) return null;
  return { brand, itemType, confidence: Number.isFinite(confidence) ? confidence : 0 };
}

export async function readIdentifyStream(
  body: ReadableStream<Uint8Array> | null,
  timeoutMs: number,
  onPartial?: (hint: { brand: string; itemType: string; confidence: number }) => void,
): Promise<IdentifyStreamResult> {
  if (!body) return { text: "", ttftMs: 0, toolInput: null, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, stopReason: "" };
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parser = createIdentifySseParser();
  const deadline = Date.now() + timeoutMs;
  let sent = false;
  while (Date.now() < deadline) {
    const { done, value } = await reader.read();
    if (value) parser.push(decoder.decode(value, { stream: true }));
    if (!sent && onPartial) {
      const hint = partialBrandAndType(parser.peekText());
      if (hint) {
        sent = true;
        onPartial(hint);
      }
    }
    if (done) {
      parser.push(decoder.decode());
      break;
    }
  }
  return parser.finish();
}
