import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * ON A COACHING FORM, THE DAY THE COACHING WAS HELD DATES IT (the owner, 29 Nov 2026; agent loop)
 * ============================================================================
 *
 * QA's wording (`forms/form-date-incident-only.test.ts`, the person swapped for the pack's invented Remy Calder):
 * "create a coaching form for … she was late on 10-5 and 10-15, i coached her on 10-16." The old chat dated the Coaching
 * Form 10/16, the day the coaching was held (`incident-dates.ts` decideFormDateFromDates, `heldCoachingDates`). The agent
 * loop did not: propose_form read "coached her on 10-16" as an earlier step's date, so dates_given held only 10/5 and
 * 10/15, the reply asked "Which date goes on the form?", and a model that put 10/16 on the card was refused
 * (date_not_stated). The owner chose (29 Nov 2026) that the coaching day is the Coaching Form's date: no question.
 *
 * COACHING_HELD_DATE_ENABLED on: a Coaching or Follow-Up Coaching card whose request says the day the coaching was held
 * (one day, on or after the latest incident date, never after today) is dated that day, dates_given is not sent, and
 * dated_coaching_held tells the reply once. A Corrective Action with the same words still asks, as before.
 */

const FLAG = "COACHING_HELD_DATE_ENABLED";
const REPORT = "The owner (29 Nov 2026): on a Coaching Form the day the coaching was held is the form's date; the agent loop asked \"Which date goes on the form?\" for \"late on 10-5 and 10-15, i coached her on 10-16\"";
const T1 = "create a coaching form for Remy Calder at Kearney, she was late on 10-5 and 10-15, i coached her on 10-16.";
const ACCOUNT = "Remy was late on 10-5 and 10-15. I coached her on 10-16.";
const CA_T1 = "write up Remy Calder at Kearney, she was late on 10-5 and 10-15, i coached her on 10-16.";

type Facts = { dates_given?: unknown; dated_coaching_held?: { date?: string; say_exactly?: string } };
type Result = { facts?: Facts; reason_code?: string } | null;
const result = (view: LoopView) => lastResult(view, "propose_form") as Result;
const formDate = (proposal: unknown) => (proposal as { formDate?: string | null } | null)?.formDate ?? null;

/** The model: one propose_form call (with `incidentDate`, or none), then a reply that asks only when the tool says the dates are a question. */
const model = (templateKey: string, incidentDate: string | undefined, seen: Result[]) =>
  loopStandIn((view): LoopDecision => {
    const done = result(view);
    if (done) {
      seen.push(done);
      return { text: done.facts?.dates_given ? "Here is the card. You mentioned more than one date (**10/05/2026**, **10/15/2026**). Which date goes on the form?" : `Here is the card.${done.facts?.dated_coaching_held?.say_exactly ? `\n\n${done.facts.dated_coaching_held.say_exactly}` : ""}` };
    }
    return { tool: "propose_form", input: { template_key: templateKey, employee_id: "e-2", what_happened: ACCOUNT, ...(incidentDate ? { incident_date: incidentDate } : {}), person_evidence: evidenceFrom(view, "Remy Calder") } };
  });

function start(t: ReplayContext) {
  vi.setSystemTime(new Date("2026-11-29T18:00:00Z"));
  t.directory([...STAFF]);
  t.as("salon_director", KEARNEY);
}

const fixed = (id: string, title: string, run: (t: ReplayContext) => Promise<void>): ReplayCase => ({
  id,
  title,
  report: REPORT,
  status: "fixed",
  fixFlags: ["AGENT_LOOP_ENABLED", FLAG],
  async run(t) {
    if (!t.loopOn?.()) return;
    start(t);
    await run(t);
  },
});

export const NOV29_COACHING_HELD_DATE_CASES: ReplayCase[] = [
  fixed("nov29-coaching-held-date-no-question", `"${T1}" (the model leaves incident_date empty): the card is dated 2026-10-16, the reply never asks which date, and Create saves 2026-10-16`, async (t) => {
    const seen: Result[] = [];
    t.loopModel!(model("coaching", undefined, seen));
    const thread = t.thread();
    const reply = await thread.say(T1);
    expect(seen.at(-1)?.facts?.dates_given, "propose_form still sent dates_given (the reply asks which date)").toBeUndefined();
    expect(seen.at(-1)?.facts?.dated_coaching_held?.date).toBe("2026-10-16");
    expect(reply.content, `the reply asked which date:\n${reply.content}`).not.toMatch(/Which date goes on the form/i);
    expect(formDate(thread.proposal), "the card is not dated the day the coaching was held").toBe("2026-10-16");
    const id = await thread.create();
    expect(t.values(id).form_date, "Create saved another date").toBe("2026-10-16");
  }),
  fixed("nov29-coaching-held-date-model-choice-kept", `"${T1}" (the model puts 2026-10-16 on the card, as the rules book says): never refused as a date the manager did not give`, async (t) => {
    const seen: Result[] = [];
    t.loopModel!(model("coaching", "2026-10-16", seen));
    const thread = t.thread();
    await thread.say(T1);
    expect(seen.at(-1)?.reason_code, "propose_form refused the coaching day").toBeUndefined();
    expect(formDate(thread.proposal)).toBe("2026-10-16");
  }),
  fixed("nov29-coaching-held-date-ca-still-asks", `A Corrective Action, "${CA_T1}": the coaching is an earlier step there, so the two incident dates are still the one question`, async (t) => {
    const seen: Result[] = [];
    t.loopModel!(model("dpoa", undefined, seen));
    const thread = t.thread();
    await thread.say(CA_T1);
    expect(seen.at(-1)?.facts?.dated_coaching_held, "a Corrective Action was dated the coaching day").toBeUndefined();
    expect(seen.at(-1)?.facts?.dates_given, "the Corrective Action's two incident dates were not asked about").toBeDefined();
  }),
];
