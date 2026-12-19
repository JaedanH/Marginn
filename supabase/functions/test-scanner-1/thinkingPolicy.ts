/** Request thinking settings that forced tool use will accept. */

export function thinkingCannotBeDisabled(errorText: string): boolean {
  return /thinking cannot be disabled/i.test(errorText);
}

/** Sonnet 5.5 rejects `thinking: disabled` when tool use is forced. Omit the field. */
export function thinkingParamForModel(
  model: string,
  errorText = "",
): { type: string } | undefined {
  if (thinkingCannotBeDisabled(errorText)) return undefined;
  const id = model.toLowerCase();
  if (id.includes("sonnet-5-5")) return undefined;
  if (id.includes("haiku") || id.includes("sonnet")) return { type: "disabled" };
  return undefined;
}
