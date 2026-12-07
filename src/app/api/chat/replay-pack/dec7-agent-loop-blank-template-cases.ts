import { expect, vi } from "vitest";

import { describeBlankForm } from "@/lib/forms/forms-guide";
import { seedTemplates } from "@/lib/forms/forms-guide-answer";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * "SHOW ME A BLANK POLICY REVIEW" SHOWS THE FORM, FOR NOBODY (BLANK_TEMPLATE_PREVIEW_ENABLED; Pau, 7 Dec 2026)
 * ============================================================================
 *
 * "'Show a blank <form>' must show the template without asking for an employee." The loop had no tool that shows a blank
 * template, so the model started a card (propose_form) and the reply was "Who is this Policy Review for?". The stand-in
 * does what production's model did: it calls propose_form for the form with nobody named. Off (production today) that
 * answers the who-question, and the case fails. On, propose_form refuses (blank_template_asked) and read_forms_guide with
 * blank true gives the model the form's own sections and lines from its published template: no card, no who-question.
 * The wording is the report's.
 */
const FLAG = "BLANK_TEMPLATE_PREVIEW_ENABLED";
const REPORT = "Pau, 7 Dec 2026: \"'Show a blank <form>' must show the template without asking for an employee\"";

type Blank = { blank_forms?: { form: string; template_key: string; sections: { section?: { untrusted_text: string }; fields: { untrusted_text: string } }[] }[] };

async function ask(t: ReplayContext, words: string, key: string) {
  vi.setSystemTime(new Date("2026-12-07T16:00:00Z"));
  t.directory([...STAFF]);
  t.as("salon_director", KEARNEY);
  const model = loopStandIn((view: LoopView) => {
    const blank = lastResult(view, "read_forms_guide") as Blank | null;
    if (blank) {
      const form = blank.blank_forms?.[0];
      const lines = (form?.sections ?? []).map((entry) => `${entry.section?.untrusted_text ?? ""}: ${entry.fields.untrusted_text}`).join("\n");
      return { text: `Here's a blank ${form?.form ?? "form"}:\n${lines}` };
    }
    const card = lastResult(view, "propose_form") as { reason_code?: string; ask_exactly?: string } | null;
    if (!card) return { tool: "propose_form", input: { template_key: key } };
    if (card.reason_code === "blank_template_asked") return { tool: "read_forms_guide", input: { question: words, form: words, blank: true } };
    return { text: card.ask_exactly ?? "Here's the form." };
  });
  t.loopModel!(model);
  const reply = await t.thread().say(words);
  const output = model.views.flatMap((view) => view.results.filter((result) => result.tool === "read_forms_guide")).at(-1)?.output as Blank | undefined;
  return { reply, output };
}

const blankCase = (id: string, words: string, key: string): ReplayCase => ({
  id,
  title: `"${words}" (a Salon Director, the loop): the form's sections and lines from its template reach the model, and nobody is asked who it is for`,
  report: REPORT,
  status: { open: `${FLAG} is off in production` },
  fixFlags: ["AGENT_LOOP_ENABLED", FLAG],
  async run(t) {
    if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") throw new Error("the loop is off in this run");
    const { reply, output } = await ask(t, words, key);
    expect(reply.content, "the reply asked who the blank form is for").not.toMatch(/who is this/i);
    expect(reply.formProposal, "a blank form made a card").toBeUndefined();
    const form = output?.blank_forms?.find((entry) => entry.template_key === key);
    expect(form, `the blank form did not reach the model:\n${reply.content}`).toBeDefined();
    const template = seedTemplates().find((entry) => entry.key === key)!;
    const sent = JSON.stringify(form!.sections);
    for (const label of describeBlankForm(template).flatMap((entry) => entry.fields).slice(0, 4)) expect(sent).toContain(JSON.stringify(label).slice(1, -1));
  },
});

export const DEC7_AGENT_LOOP_BLANK_TEMPLATE_CASES: ReplayCase[] = [
  blankCase("dec7-agent-loop-blank-policy-review", "show me a blank policy review", "policy-review"),
  blankCase("dec7-agent-loop-blank-exit-form", "show a blank exit form", "stc-exit"),
  blankCase("dec7-agent-loop-blank-coaching-form", "can I see a blank coaching form", "coaching"),
];
