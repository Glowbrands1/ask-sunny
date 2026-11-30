import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, headingWith, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * PRIOR ACTIONS TYPED WITH NO COMMA, ON THE AGENT LOOP (ported from Ask Bubbles 2ff056c0f, 8093b9efb, 226548870;
 * QA, 26 Oct 2026, both apps)
 * ============================================================================
 *
 * The manager's words (the employee is the pack's invented Remy Calder):
 *   - "prior coaching verbal 6/25 written 7/28 no deduct": Prior actions read "Verbal warning — 06/25/2026; Written
 *     warning — verbal 6/25 — 07/28/2026" (QA's October triage, docs/parity-log/oct-pr-triage.md, #255);
 *   - "verbal prior coachings 9/8 9/15 9/25": "Coaching — 09/08/2026; Coaching — 9/8 — 09/15/2026; Coaching — 9/8 9/15
 *     — 09/25/2026", one date taking the dates before it;
 *   - "… no call no show today. I coached her on 10-16 and gave a verbal on 10-21.": neither step listed, and the form
 *     dated 10/21.
 *
 * Production runs the agent loop. propose_form reads the manager's steps with `statedPriorActions`
 * (`forms/prior-actions.ts`, which reads them with `priorSteps` in `forms/form-date-answer.ts`) and gives them to the model as prior_steps_said, which the rules book tells it to copy; the
 * same reading keeps a prior step's date off the form. The stand-in model does what the rules book says: it copies
 * prior_steps_said when it is there, and dates the form as the manager's turn reads to it (for the third turn, 10/21,
 * as QA saw). The card, the reply and the form saved at Create are checked. PRIOR_ACTIONS_NO_COMMA_ENABLED.
 */

const FLAG = "PRIOR_ACTIONS_NO_COMMA_ENABLED";
const REPORT = 'QA, 26 Oct 2026 (Ask Bubbles #187, this app\'s #255, never merged here; the October triage, 10 Nov 2026): "prior coaching verbal 6/25 written 7/28 no deduct"';

type Said = { readonly key: string; readonly text: string; readonly incidentDate: string | null; readonly heading: RegExp; readonly priors: readonly string[]; readonly formDate: string };

const SAID: readonly Said[] = [
  {
    key: "spaced-list",
    text: "create a ca for remy calder, she was late on 10-20-26. prior coaching verbal 6/25 written 7/28 no deduct",
    incidentDate: "2026-10-20",
    heading: /attendance/i,
    priors: ["Verbal warning — 06/25/2026", "Written warning — 07/28/2026"],
    formDate: "2026-10-20",
  },
  {
    key: "triage",
    text: "create a ca for remy calder, she was late on 10-20-26. prior verbal 9/1 written 9/15",
    incidentDate: "2026-10-20",
    heading: /attendance/i,
    priors: ["Verbal warning — 09/01/2026", "Written warning — 09/15/2026"],
    formDate: "2026-10-20",
  },
  {
    key: "bare-dates",
    text: "perf ca remy calder below goal verbal prior coachings 9/8 9/15 9/25 no deduct",
    incidentDate: null,
    heading: /performance|standards|conduct/i,
    priors: ["Coaching — 09/08/2026", "Coaching — 09/15/2026", "Coaching — 09/25/2026"],
    formDate: "2026-10-26",
  },
  {
    key: "second-sentence",
    text: "Write up Remy Calder, Tanning Consultant, Kearney, no call no show today. I coached her on 10-16 and gave a verbal on 10-21.",
    incidentDate: "2026-10-21",
    heading: /attendance/i,
    priors: ["Coaching — 10/16/2026", "Verbal warning — 10/21/2026"],
    formDate: "2026-10-26",
  },
];

/** All lowercase, sentence case (the first letter of each sentence capitalized), and ALL CAPS (as the sibling's cases). */
function casings(text: string): readonly (readonly [string, string])[] {
  const lower = text.toLowerCase();
  const sentence = lower.replace(/(^|[.!?]\s+)([a-z])/g, (_, lead: string, letter: string) => lead + letter.toUpperCase()).replace(/\bi\b/g, "I");
  return [
    ["lower", lower],
    ["sentence", sentence],
    ["caps", text.toUpperCase()],
  ];
}

type Result = { card?: { prior_actions?: string | null } | null; facts?: { prior_steps_said?: readonly string[] } } | null;

async function play(t: ReplayContext, said: Said, text: string) {
  vi.setSystemTime(new Date("2026-10-26T15:00:00Z"));
  t.directory([...STAFF]);
  t.as("salon_director", KEARNEY);
  const facts: Result[] = [];
  t.loopModel!(loopStandIn((view: LoopView): LoopDecision => {
    const result = lastResult(view, "propose_form") as Result;
    const proposals = view.results.filter((entry) => entry.tool === "propose_form").length;
    const base = {
      template_key: "dpoa",
      employee_name: "Remy Calder",
      person_evidence: evidenceFrom(view, /remy calder/i.exec(text)![0]),
      what_happened: text.split(/\.\s|\s(?:verbal\s+)?prior\s/i)[0],
      ...(said.incidentDate ? { incident_date: said.incidentDate } : {}),
      policy: headingWith(view, said.heading),
    };
    if (!result) return { tool: "propose_form", input: base };
    if (proposals === 1) {
      facts.push(result);
      // The rules book: prior_actions from propose_form's prior_steps_said when it is there.
      const steps = result.facts?.prior_steps_said ?? [];
      if (steps.length > 0) return { tool: "propose_form", input: { ...base, prior_actions: steps.join("; "), prior_actions_evidence: evidenceFrom(view, text) } };
    }
    return { text: `Here's the Corrective Action Form for **Remy**.\n\n**Prior actions:** ${result.card?.prior_actions ?? ""}` };
  }));
  const thread = t.thread();
  const reply = await thread.say(text);
  const card = (thread.proposal ?? {}) as { priorActions?: string | null; formDate?: string | null };
  t.draftWrites({ observation: "Observed:\nRemy did not meet the expectation.\n\nExpectation:\nRemy is expected to meet it." });
  const id = await thread.create();
  const row = (t.forms() as { id: string; form_date?: string | null }[]).find((form) => form.id === id);
  return { reply, card, said: facts[0]?.facts?.prior_steps_said ?? [], saved: t.values(id), formDate: row?.form_date ?? null };
}

export const NOV10_PRIOR_ACTIONS_NO_COMMA_CASES: ReplayCase[] = SAID.flatMap((said) =>
  casings(said.text).map(([casing, text]) => ({
    id: `nov10-prior-actions-no-comma-${said.key}-${casing}`,
    title: `"${text}" — Prior actions are ${said.priors.join("; ")}, each with only its own words, on the card and the saved form, and the form is dated ${said.formDate}`,
    report: `${REPORT}; ${said.key}, ${casing}`,
    status: { open: "prior_steps_said gives a later step the words before it (\"Written warning — verbal 6/25 — 07/28/2026\"), or misses a step in a second sentence" },
    fixFlags: [FLAG],
    async run(t: ReplayContext) {
      // Production runs every chat on the loop; this case is about the loop's reading.
      if (!t.loopOn?.()) throw new Error("the agent loop is off: this case is about the loop's reading");
      const { reply, card, said: steps, saved, formDate } = await play(t, said, text);
      expect(steps, `the model is not told the manager's steps:\n${reply.content}`).toEqual(said.priors);
      expect(card.priorActions ?? "", `the card's Prior actions:\n${reply.content}`).toBe(said.priors.join("; "));
      expect(reply.content, "the reply's Prior actions").toContain(`**Prior actions:** ${said.priors.join("; ")}`);
      expect(saved.prior_actions ?? "", JSON.stringify(saved)).toBe(said.priors.join("; "));
      expect(saved.prior_actions ?? "", "a step carries another step's date").not.toMatch(/— (?:verbal |written )?\d{1,2}\/\d{1,2}(?:\/\d{2,4})?(?: \d{1,2}\/\d{1,2})* —/i);
      expect(formDate, `the saved form is dated a prior step's day (card ${JSON.stringify(card.formDate)})`).toBe(said.formDate);
    },
  })),
);
