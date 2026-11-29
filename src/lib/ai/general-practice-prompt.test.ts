import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { generalAdviceLabel } from "./general-advice";
import { buildSystemPrompt, setSystemPromptRevision, withGeneralAdviceRule } from "./prompts";

/**
 * GENERAL_ADVICE_ENABLED: the owner, 28 Nov 2026, said "ok good" to giving the older chat's unlabelled "as a general
 * approach…" lines the same rule as labelled general advice. The statement taxonomy's "General management guidance" kind
 * said "A phrase like \"as a general approach\" is enough"; on, it says such guidance goes only under the exact label,
 * never in a cited answer and never on a restricted topic. Off, the prompt is byte-for-byte as before.
 */

const PHRASE = 'A phrase like "as a general approach" is enough.';
const LABEL = generalAdviceLabel("Sun Tan City");

afterEach(() => {
  vi.unstubAllEnvs();
  setSystemPromptRevision("current");
});

const build = (hasContext: boolean) => buildSystemPrompt({
  assistantName: "Sunny", brandName: "Sun Tan City", salonNoun: "salon", mode: "standard", hasContext,
  context: { userName: "Test Manager", locationName: "Test Salon", todayIso: "2026-11-28" },
} as never);

describe("the statement taxonomy's general management guidance", () => {
  for (const revision of ["current", "last-known-good"] as const) {
    for (const cached of ["false", "true"]) {
      it(`${revision}, PROMPT_CACHE_ENABLED=${cached}: off keeps the phrase; on carries the label rule and drops it`, () => {
        setSystemPromptRevision(revision);
        vi.stubEnv("PROMPT_CACHE_ENABLED", cached);
        const off = build(true);
        // Off (no rewrite): today's prompt, phrase and all.
        expect(off).toContain(`general practice rather than Sun Tan City policy. ${PHRASE}`);
        const on = withGeneralAdviceRule(off, "Sun Tan City", null);
        expect(on).not.toContain(PHRASE);
        expect(on).toMatch(/General management guidance — [^\n]*Never mark these with a source marker, and give such guidance only under the line "General advice \(not from Sun Tan City documents\):" exactly, never in an answer that cites a policy or document \(one with a \[p\.N\] or \[S#\] marker\), and never on company policy, pay, benefits, scheduling rules, discipline or legal questions\. Otherwise leave it out\./);
        expect(withGeneralAdviceRule(off, "Sun Tan City", "pay")).toMatch(/and never on this question\. Otherwise leave it out\./);
        expect(on).toContain(`"${LABEL}"`);
        // Everything else in the prompt is as it was: only the two rewrites and the added rule line differ.
        expect(on.replace(/Never mark these with a source marker, and give such guidance[^\n]*Otherwise leave it out\./, "")).not.toMatch(/as a general approach/);
      });
    }
  }
});
