import { thinkingHeadroomEnabled } from "@/lib/config/chat-quality-flags";

/**
 * ============================================================================
 * THE THINKING NEVER USES UP A STEP'S ANSWER ROOM (THINKING_HEADROOM_ENABLED)
 * ============================================================================
 *
 * The owner, 29 Nov 2026, from the chat latency report (production traces, 22–29 Nov): a loop step sometimes spent its
 * whole 2,048-token output allowance thinking. It ended "length" with no text and no tool call, and `run.ts` asked it
 * again (the cut-while-thinking retry): about 25 s lost, 2 times in this app's week and most of its 50 s+ tail.
 *
 * The loop thinks adaptively (`thinking: { type: "adaptive" }`, `effort`), and on this app's models adaptive thinking has
 * no budget to set: `budget_tokens` is refused by the API, and effort is the only control of how much the model thinks.
 * Lowering effort would make the AI think less, which the owner ruled out. So the ceiling is raised instead: thinking
 * counts toward `max_tokens`, and with the flag on each loop call asks for its answer allowance (the same as before)
 * plus LOOP_THINKING_HEADROOM_TOKENS. The model is never told the ceiling, so it neither thinks nor writes more; a step
 * that thinks no more than it did before is unchanged.
 *
 * Why 6,144: a step's first token (the end of its thinking: thinking is not shown, so nothing streams while it runs)
 * must arrive within the first-token limit (AI_MAIN_TIMEOUT_MS, 45 s). At the measured ~100 output tokens a second
 * (10.2 ms a token, R² 0.94, the report's fit), at most ~4,400 tokens of thinking fit in that wait, under 6,144. So a
 * step that thinks within the time limit always keeps its whole answer allowance, and can no longer end at the
 * allowance with no answer. A longer think meets the time limit, as it would have on its retry.
 */
export const LOOP_THINKING_HEADROOM_TOKENS = 6144;

/** A loop call's max output tokens: the answer allowance, plus the thinking headroom with the flag on. Off, as before. */
export function loopMaxOutputTokens(answerTokens: number): number {
  return thinkingHeadroomEnabled() ? answerTokens + LOOP_THINKING_HEADROOM_TOKENS : answerTokens;
}

/**
 * THINKING_HEADROOM_ENABLED: a step's thinking tokens, from the AI SDK's usage (`outputTokenDetails.reasoningTokens`,
 * Anthropic's `usage.output_tokens_details.thinking_tokens`), so a measurement can tell thinking from writing. Null when
 * the call did not report them (and always off: the trace stays as it was).
 */
export function stepThinkingTokens(usage: { outputTokenDetails?: { reasoningTokens?: number } } | undefined): number | null {
  if (!thinkingHeadroomEnabled()) return null;
  const value = usage?.outputTokenDetails?.reasoningTokens;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}
