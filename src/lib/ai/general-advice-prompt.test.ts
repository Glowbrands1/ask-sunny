import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { agentLoopRules, agentLoopSystem } from "./agent-loop/prompt";
import { generalAdviceLabel } from "./general-advice";
import { buildSystemPrompt, withGeneralAdviceRule } from "./prompts";

/**
 * GENERAL_ADVICE (the owner, 28 Nov 2026): the rule reaches both the agent loop (its per-turn lines, so the cached
 * rules book and its fixtures are unchanged) and the chat's system prompt, only when the flag is on.
 */

afterEach(() => vi.unstubAllEnvs());

const facts = (generalAdvice?: { topic: "pay" | null }) =>
  agentLoopSystem({ managerName: "Test Testy", role: "manager", salons: ["Kearney"], today: "2026-11-28", templates: [], headings: [], openFormId: null, ...(generalAdvice ? { generalAdvice } : {}) });

describe("the agent loop", () => {
  it("off: no general advice line, and the rules book is still the fixture", () => {
    expect(facts()).not.toMatch(/General advice/);
    expect(agentLoopRules()).toBe(readFileSync(new URL("./agent-loop/__fixtures__/sunny-system-rules.txt", import.meta.url), "utf8"));
  });

  it("on: the per-turn line carries the label with the app's own brand", () => {
    expect(facts({ topic: null })).toContain(`"${generalAdviceLabel("Sun Tan City")}"`);
    expect(facts({ topic: "pay" })).toMatch(/This question is about pay and wages: no general advice on it\./);
  });
});

describe("the chat's system prompt", () => {
  const build = (hasContext: boolean) => buildSystemPrompt({
    assistantName: "Sunny", brandName: "Sun Tan City", salonNoun: "salon", mode: "standard", hasContext,
    context: { userName: "Test Manager", locationName: "Test Salon", todayIso: "2026-11-28" },
  } as never);

  it("the rule follows the uncovered-question rule, and the no-match line defers to it (both templates)", () => {
    for (const cached of ["false", "true"]) {
      vi.stubEnv("PROMPT_CACHE_ENABLED", cached);
      const before = build(false);
      expect(before).toContain("offer general guidance only if it genuinely helps, and label it as general.");
      const ruled = withGeneralAdviceRule(before, "Sun Tan City", null);
      expect(ruled).toMatch(/say what you would need, and stop\.[^\n]*\n- General advice when the company documents have nothing/);
      expect(ruled).not.toContain("offer general guidance only if it genuinely helps");
      expect(ruled).toContain(`"${generalAdviceLabel("Sun Tan City")}"`);
      expect(withGeneralAdviceRule(build(true), "Sun Tan City", "legal")).toMatch(/This question is about legal and HR-legal matters: no general advice on it\./);
    }
  });
});
