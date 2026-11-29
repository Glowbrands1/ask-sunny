import { expect, vi } from "vitest";

import { TEMPLATE_SEEDS } from "@/lib/forms/library";
import { DEFAULT_PERMISSION_MATRIX, hasPermission } from "@/lib/permissions";
import type { Permission } from "@/types";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * "WHAT IS A CA?" AND "WHICH FORMS CAN I CREATE HERE?" REACH THE MODEL FROM THE FORMS LIBRARY (FORMS_GUIDE_ENABLED)
 * ============================================================================
 *
 * Port of Ask Bubbles' forms guide (the owner, 26 Oct 2026: "guide managers on the differences of each form, like what
 * is a CA, what is coaching and so on. Read the forms and that should be the answer."; CLAUDE.md section 5). Production
 * here answers through the agent loop, which never reaches the chat route's own forms-guide answer
 * (`nov10-forms-guide-cases.ts`), so the loop reads the guide as a tool, read_forms_guide. These cases run the real chat
 * route with production's flags, ask in a manager's words, and assert the forms' own template words reach the model:
 * the prompt names the tool, and its result carries the Corrective Action Form's own description and what this Salon
 * Director may create. With the flag off (production today) the loop has no such tool, so nothing reaches the model.
 */
const FLAG = "FORMS_GUIDE_ENABLED";
const REPORT = "The owner, 26 Oct 2026 (port of Ask Bubbles' forms guide): \"guide managers on the differences of each form, like what is a CA\"; CLAUDE.md section 5";
const offline = process.env.AGENT_LOOP_LIVE !== "1";

type GuideOutput = {
  guide_answer?: { untrusted_text: string };
  forms?: { form: string; what_it_is?: { untrusted_text: string }; records?: { untrusted_text: string }; who_can_create: string[]; you_can_create: boolean }[];
};

const seed = (key: string) => TEMPLATE_SEEDS.find((entry) => entry.key === key)!;
const firstSentence = (text: string) => /^(.+?[.!?])(?:\s|$)/.exec(text.trim())?.[1] ?? text.trim();

async function ask(t: ReplayContext, words: string) {
  vi.setSystemTime(new Date("2026-11-29T16:00:00Z"));
  t.directory([...STAFF]);
  t.as("salon_director", KEARNEY);
  const model = loopStandIn((view: LoopView) => (lastResult(view, "read_forms_guide") ? { text: "Here's what the forms library says." } : { tool: "read_forms_guide", input: { question: words } }));
  t.loopModel!(model);
  const reply = await t.thread().say(words);
  const output = model.views.flatMap((view) => view.results.filter((result) => result.tool === "read_forms_guide")).at(-1)?.output as GuideOutput | undefined;
  return { model, output, reply };
}

const loopCase = (id: string, words: string, title: string, check: (got: Awaited<ReturnType<typeof ask>>) => void): ReplayCase => ({
  id,
  title,
  report: REPORT,
  status: { open: "the loop has no read_forms_guide with the flag off: the forms' template words never reach the model" },
  fixFlags: [FLAG],
  async run(t) {
    // Production's loop only (a stand-in model): without it there is nothing to assert, so the case fails as open.
    if (!offline) return;
    expect(t.loopOn?.(), "the loop is off in this run").toBe(true);
    const got = await ask(t, words);
    expect(got.model.views[0]?.system, "the prompt does not name read_forms_guide").toContain("- read_forms_guide:");
    expect(got.output, `read_forms_guide did not reach the model:\n${got.reply.content}`).toBeDefined();
    check(got);
    expect(got.reply.formProposal, "a forms question made a card").toBeUndefined();
  },
});

export const NOV29_FORMS_GUIDE_LOOP_CASES: ReplayCase[] = [
  loopCase(
    "nov29-forms-guide-loop-what-is-a-ca",
    "What is a CA?",
    "\"What is a CA?\" (a Salon Director, the loop): read_forms_guide gives the model the Corrective Action Form's own description and sections from the template, and that this manager can create it",
    ({ output }) => {
      const ca = seed("dpoa");
      expect(output!.guide_answer?.untrusted_text, "the guide's answer is not the template's").toContain(`**${ca.name}** — ${ca.description}`);
      expect(output!.guide_answer?.untrusted_text).toContain("What it records: ");
      expect(output!.guide_answer?.untrusted_text).toContain("You can create it");
      const listed = output!.forms!.find((entry) => entry.form === ca.name);
      expect(listed?.what_it_is?.untrusted_text, "the Corrective Action Form's own words are not in the result").toBe(firstSentence(ca.description));
      expect(listed?.you_can_create, "a Salon Director may create a Corrective Action Form").toBe(true);
      expect(listed?.who_can_create).toContain("Salon Director");
    },
  ),
  loopCase(
    "nov29-forms-guide-loop-which-forms-can-i-create",
    "which forms can I create here?",
    "\"which forms can I create here?\" (a Salon Director, the loop): read_forms_guide gives the model exactly the forms the role matrix lets a Salon Director create, and the ones it does not",
    ({ output }) => {
      const mine = TEMPLATE_SEEDS.filter((entry) => hasPermission(DEFAULT_PERMISSION_MATRIX, "salon_director", entry.requiredPermission as Permission)).map((entry) => entry.name).sort();
      expect(mine.length).toBeGreaterThan(1);
      expect(output!.guide_answer?.untrusted_text, "the guide's list is not the role's").toContain(`As a Salon Director you can create these ${mine.length} forms in Sunny:`);
      for (const name of mine) expect(output!.guide_answer?.untrusted_text).toContain(`- ${name}`);
      expect(output!.forms!.filter((entry) => entry.you_can_create).map((entry) => entry.form).sort(), "you_can_create is not the role matrix's answer").toEqual(mine);
      // EPPs are District Manager and above: listed as forms, never as this manager's.
      const epp = output!.forms!.find((entry) => entry.form === seed("sdit-epp").name);
      expect(epp?.you_can_create).toBe(false);
    },
  ),
];
