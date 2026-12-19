/** Per-model identify request shape. Sonnet 5.5 rejects forced tool_choice. */

import { IDENTIFY_PROMPT, IDENTIFY_SCHEMA } from "./identifySchema.ts";
import { thinkingParamForModel } from "./thinkingPolicy.ts";

export function modelRejectsForcedTools(model: string): boolean {
  return model.toLowerCase().includes("sonnet-5-5");
}

export function buildIdentifyRequest(input: {
  model: string;
  content: unknown[];
  stream: boolean;
  maxTokens?: number;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: input.model,
    max_tokens: input.maxTokens ?? 160,
    // The identify prefix is under the model minimum, so cache_control never writes.
    system: input.stream
      ? [{ type: "text", text: IDENTIFY_PROMPT }]
      : IDENTIFY_PROMPT,
    messages: [{ role: "user", content: input.content }],
  };
  if (input.stream) body.stream = true;

  if (modelRejectsForcedTools(input.model)) {
    body.messages = [{
      role: "user",
      content: [
        ...input.content,
        { type: "text", text: "Reply with one JSON object only. No markdown." },
      ],
    }];
  } else {
    body.tools = [{
      name: "identify_item",
      description: "Return the item identification.",
      input_schema: IDENTIFY_SCHEMA,
    }];
    body.tool_choice = { type: "tool", name: "identify_item" };
  }

  const thinking = thinkingParamForModel(input.model);
  if (thinking) body.thinking = thinking;
  return body;
}
