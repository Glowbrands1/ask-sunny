import { afterEach, describe, expect, it } from "vitest";

import { mainAnswerTimeoutMs } from "@/lib/config/ai-timeouts";
import { CLAUDE_MAX_TOKENS } from "@/lib/config/models";

import { LOOP_THINKING_HEADROOM_TOKENS, loopMaxOutputTokens, stepThinkingTokens } from "./thinking-headroom";

/**
 * THINKING_HEADROOM_ENABLED (the owner, 29 Nov 2026; the chat latency report: steps cut at 2,048 output tokens while
 * thinking, ~25 s each, then asked again). The request the loop sends, through the real Anthropic provider (a stand-in
 * fetch plays the API, including its rule that thinking counts toward max_tokens): off, as before; on, the answer
 * allowance plus the headroom, the same adaptive thinking and effort, and a step that thinks past 2,048 tokens still
 * answers. The replay case `nov29-thinking-headroom-step-not-asked-again` runs the same through the chat route.
 */

const FLAG = "THINKING_HEADROOM_ENABLED";
const saved = process.env[FLAG];
afterEach(() => {
  if (saved === undefined) delete process.env[FLAG];
  else process.env[FLAG] = saved;
});

/** The loop's provider options (`run.ts` LOOP_PROVIDER_OPTIONS): adaptive thinking at the app's effort. */
const LOOP_OPTIONS = { anthropic: { thinking: { type: "adaptive" }, effort: "medium" } };

function sse(events: readonly Record<string, unknown>[]): Response {
  const body = events.map((event) => `event: ${String(event.type)}\ndata: ${JSON.stringify(event)}\n\n`).join("");
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

/**
 * The API, played: the step needs `thinking` tokens of thinking and `writing` of answer. Thinking counts toward
 * max_tokens; when both do not fit, the response stops at max_tokens with the thinking block only (no text), as the
 * production steps did.
 */
function anthropicApi(need: { thinking: number; writing: number }, sent: Record<string, unknown>[]) {
  return async (_url: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    sent.push(body);
    const ceiling = Number(body.max_tokens);
    const fits = need.thinking + need.writing <= ceiling;
    const thinkingUsed = Math.min(need.thinking, ceiling);
    const output = fits ? need.thinking + need.writing : ceiling;
    return sse([
      { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model: String(body.model), content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } },
      { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } },
      ...(fits ? [{ type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "sig" } }] : []),
      { type: "content_block_stop", index: 0 },
      ...(fits
        ? [
            { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
            { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Here's the card." } },
            { type: "content_block_stop", index: 1 },
          ]
        : []),
      { type: "message_delta", delta: { stop_reason: fits ? "end_turn" : "max_tokens" }, usage: { output_tokens: output, output_tokens_details: { thinking_tokens: thinkingUsed } } },
      { type: "message_stop" },
    ]);
  };
}

async function loopStep(need: { thinking: number; writing: number }, answerTokens = CLAUDE_MAX_TOKENS.standard) {
  const { streamText } = await import("ai");
  const { createAnthropic } = await import("@ai-sdk/anthropic");
  const sent: Record<string, unknown>[] = [];
  const model = createAnthropic({ apiKey: "test-key", fetch: anthropicApi(need, sent) as typeof fetch })("claude-sonnet-5");
  const result = streamText({
    model,
    messages: [{ role: "user", content: "last day worked will be nov 23, notice was given last Monday, eligible for rehire" }],
    maxOutputTokens: loopMaxOutputTokens(answerTokens),
    providerOptions: LOOP_OPTIONS as never,
  });
  const steps = await result.steps;
  const last = steps.at(-1)!;
  return { body: sent[0]!, finishReason: last.finishReason, text: last.text, thinking: stepThinkingTokens(last.usage as never) };
}

describe("THINKING_HEADROOM: the loop's output ceiling", () => {
  it("off: the answer allowance, as before, and no thinking tokens recorded", () => {
    delete process.env[FLAG];
    expect(loopMaxOutputTokens(CLAUDE_MAX_TOKENS.standard)).toBe(2048);
    expect(loopMaxOutputTokens(CLAUDE_MAX_TOKENS.detailed)).toBe(4096);
    expect(loopMaxOutputTokens(CLAUDE_MAX_TOKENS.standard * 2)).toBe(4096);
    expect(stepThinkingTokens({ outputTokenDetails: { reasoningTokens: 1200 } })).toBeNull();
  });

  it("on: the allowance plus the headroom; thinking tokens read from the step's usage", () => {
    process.env[FLAG] = "true";
    expect(loopMaxOutputTokens(CLAUDE_MAX_TOKENS.standard)).toBe(2048 + LOOP_THINKING_HEADROOM_TOKENS);
    expect(loopMaxOutputTokens(CLAUDE_MAX_TOKENS.detailed)).toBe(4096 + LOOP_THINKING_HEADROOM_TOKENS);
    expect(stepThinkingTokens({ outputTokenDetails: { reasoningTokens: 1200 } })).toBe(1200);
    expect(stepThinkingTokens({})).toBeNull();
  });

  it("the headroom holds more thinking than fits in the first-token wait, so a step that answers in time keeps its whole allowance", () => {
    // Thinking is not shown, so nothing streams until it ends: it must end within the first-token limit. At the measured
    // 10.2 ms per output token (the report's fit over 290 timed steps) that is ~4,400 tokens at 45 s, under the headroom.
    const thinkableInFirstTokenWait = Math.ceil(mainAnswerTimeoutMs() / 10.2);
    expect(thinkableInFirstTokenWait).toBeLessThan(LOOP_THINKING_HEADROOM_TOKENS);
  });
});

describe("THINKING_HEADROOM: the request the Anthropic API receives", () => {
  it("off: max_tokens 2048, and a step that thinks 3,000 tokens ends at the allowance with no answer (today's cut)", async () => {
    delete process.env[FLAG];
    const step = await loopStep({ thinking: 3000, writing: 400 });
    expect(step.body.max_tokens).toBe(2048);
    expect(step.body.thinking).toEqual({ type: "adaptive" });
    expect(step.finishReason).toBe("length");
    expect(step.text).toBe("");
  });

  it("on: max_tokens 8192, the same adaptive thinking and effort, no budget; the same step answers", async () => {
    process.env[FLAG] = "true";
    const step = await loopStep({ thinking: 3000, writing: 400 });
    expect(step.body.max_tokens).toBe(2048 + LOOP_THINKING_HEADROOM_TOKENS);
    // How much the model may think is unchanged: adaptive, the same effort, no thinking budget.
    expect(step.body.thinking).toEqual({ type: "adaptive" });
    expect(JSON.stringify(step.body)).not.toMatch(/budget_tokens/);
    expect((step.body.output_config as { effort?: string } | undefined)?.effort).toBe("medium");
    expect(step.finishReason).toBe("stop");
    expect(step.text).toBe("Here's the card.");
    expect(step.thinking).toBe(3000);
  });

  it("on: a short step is unchanged (thinking and answer under 2,048 either way)", async () => {
    delete process.env[FLAG];
    const off = await loopStep({ thinking: 300, writing: 200 });
    process.env[FLAG] = "true";
    const on = await loopStep({ thinking: 300, writing: 200 });
    expect([off.finishReason, off.text]).toEqual([on.finishReason, on.text]);
    const withoutCeiling = (body: Record<string, unknown>) => JSON.stringify({ ...body, max_tokens: null });
    // Only the ceiling differs in the request.
    expect(withoutCeiling(on.body)).toBe(withoutCeiling(off.body));
    expect([off.body.max_tokens, on.body.max_tokens]).toEqual([2048, 2048 + LOOP_THINKING_HEADROOM_TOKENS]);
  });
});
