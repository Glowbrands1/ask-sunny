import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision } from "./loop-stand-in";

/**
 * ============================================================================
 * A TERMINATION "EFFECTIVE IMMEDIATELY" IS DATED TODAY (Pau's ruling, 24 Nov 2026, via QA; port of Ask Bubbles)
 * ============================================================================
 *
 * In Pau's words: "effective immediately for termination - should be dated today". An exit the manager states as a
 * termination effective immediately is dated today, and its effective date is today: never blank, never asked for
 * again, never another day (a no-show date or the last day worked). A termination with its own stated date ("effective
 * 11/20", "termination date 11/20", "we fired her on 11/12", "terminated as of 11/20") keeps that date (controls).
 * Every person invented.
 */

const FLAG = "AGENT_LOOP_ENABLED";
const REPORT = "Pau's ruling (24 Nov 2026, via QA): \"effective immediately for termination - should be dated today\"";
const ORLA: DirectoryRow = { id: "e-orla-penhallow", firstName: "Orla", lastName: "Penhallow", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const TODAY = "2026-11-24";

type Card = { card?: { form_date?: string | null; reads_back?: string[] }; facts?: Record<string, unknown>; reason_code?: string } | null;

/** The exit card for Orla as a termination; `effective`: the effective_date the model passes (as a live model may). */
async function terminate(t: ReplayContext, said: string, effective?: string) {
  vi.setSystemTime(new Date(`${TODAY}T18:00:00Z`));
  t.directory([...STAFF, ORLA]);
  t.as("salon_director", KEARNEY);
  t.loopModel!(loopStandIn((view): LoopDecision => {
    const result = lastResult(view, "propose_form") as Card;
    if (result) return { text: result.card ? "Here's the Resignation/Exit Form for **Orla**." : `refused: ${result.reason_code}` };
    return {
      tool: "propose_form",
      input: {
        template_key: "stc-exit", employee_id: ORLA.id, exit_type: "termination",
        exit_evidence: { ...evidenceFrom(view, "terminate Orla Penhallow"), kind: "asks_for_exit_form" },
        person_evidence: evidenceFrom(view, "Orla Penhallow"),
        what_happened: "Orla was terminated effective immediately.",
        ...(effective ? { effective_date: effective } : {}),
      },
    };
  }));
  const thread = t.thread();
  const reply = await thread.say(said);
  expect((thread.proposal as { fromAgentLoop?: boolean } | null)?.fromAgentLoop, `no loop card was made (the case proves nothing):\n${reply.content}`).toBe(true);
  return { thread, reply };
}

const today = (thread: { readonly proposal: { formDate?: string | null } | null | undefined }, content: string) =>
  expect(thread.proposal?.formDate ?? null, `the termination effective immediately is not dated today:\n${content}`).toBe(TODAY);

const loopCase = (id: string, title: string, run: (t: ReplayContext) => Promise<void>): ReplayCase => ({
  id, title, report: REPORT, status: "fixed", fixFlags: [FLAG],
  async run(t) {
    /* Stand-ins replay the model's turns: they prove the tool, so they do not run against the live model. */
    if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
    await run(t);
  },
});

export const NOV24_AGENT_LOOP_TERMINATION_EFFECTIVE_IMMEDIATELY_CASES: ReplayCase[] = [
  loopCase("nov24-termination-effective-immediately-dated-today", "\"terminate Orla Penhallow effective immediately\": the exit card is dated today (its effective date), never blank and never asked", async (t) => {
    const { thread, reply } = await terminate(t, "terminate Orla Penhallow effective immediately");
    today(thread, reply.content);
    expect(reply.content, "the effective date was asked for again").not.toMatch(/what (?:date|day)|which (?:date|day)|effective date\?/i);
  }),
  loopCase("nov24-termination-effective-immediately-not-a-no-show-date", "\"terminate Orla Penhallow effective immediately for 3 no call no shows on 11/20, 11/21 and 11/22\", the model passing 11/22 as the effective date: dated today, never a no-show date", async (t) => {
    const { thread, reply } = await terminate(t, "terminate Orla Penhallow effective immediately for 3 no call no shows on 11/20, 11/21 and 11/22", "11/22");
    today(thread, reply.content);
  }),
  loopCase("nov24-termination-effective-immediately-not-the-last-day", "\"terminate Orla Penhallow effective immediately, her last day worked was 11/21\": dated today; the last day worked is never the termination's date", async (t) => {
    const { thread, reply } = await terminate(t, "terminate Orla Penhallow effective immediately, her last day worked was 11/21");
    today(thread, reply.content);
  }),
  // Controls: a stated termination date, in the rules book's wordings, keeps that date.
  ...([
    ["effective", "terminate Orla Penhallow, effective 11/20", "11/20", "2026-11-20"],
    ["termination-date", "terminate Orla Penhallow, termination date 11/20", "11/20", "2026-11-20"],
    ["fired-on", "terminate Orla Penhallow, we fired her on 11/12", "11/12", "2026-11-12"],
    ["terminated-as-of", "terminate Orla Penhallow, she was terminated as of 11/20", "11/20", "2026-11-20"],
  ] as const).map(([key, said, passed, date]) => loopCase(`nov24-termination-stated-date-kept-${key}`, `Control: "${said}" (a stated termination date) keeps ${passed}`, async (t) => {
    const { thread, reply } = await terminate(t, said, passed);
    expect(thread.proposal?.formDate ?? null, reply.content).toBe(date);
  })),
];
