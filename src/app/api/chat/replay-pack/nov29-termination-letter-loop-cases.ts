import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision } from "./loop-stand-in";

/**
 * ============================================================================
 * A PASTED TERMINATION LETTER OPENS THE EXIT FORM, WITH THE LETTER'S FACTS, IN THE LOOP (TERMINATION_INTAKE_ENABLED)
 * ============================================================================
 *
 * Port of Ask Bubbles (QA's 17k live test, 12 Nov 2026): "Dear <C>, Your employment with <company> is terminated
 * effective 11/10/26." got a refusal there ("I can't act on this … Want me to start the exit form?"). Production here
 * answers through the agent loop, whose rules book called such a letter "not a request yet" and whose exit card needs
 * exit_evidence asking for the exit form, so the letter could never open it. With the flag on, the rules book says a
 * pasted termination letter is the manager's record of the separation, and propose_form takes exit_evidence kind
 * termination_letter when its quote is the letter's own sentence. The tester's wording with this app's company, and a
 * longer letter with a reason and a last day; the person is invented (Calla Brisbane, as `nov12-termination-intake-cases.ts`).
 * The route's own path is `nov12-termination-intake-cases.ts`.
 */
const FLAG = "TERMINATION_INTAKE_ENABLED";
const REPORT = "QA's 17k live test (Ask Bubbles, 12 Nov 2026; port): a pasted termination letter got a refusal, not the exit card";
const CALLA: DirectoryRow = { id: "e-tl-calla-brisbane", firstName: "Calla", lastName: "Brisbane", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const QA_LETTER = "Dear Calla Brisbane, Your employment with Sun Tan City is terminated effective 11/10/26.";
const LONG_LETTER =
  "Dear Calla Brisbane,\n\nThis letter is to inform you that your employment with Sun Tan City has been terminated effective 11/10/26 due to job abandonment. Your last day worked was 11/6/26. Please return your salon key and uniform.";

type Out = { card?: { form_date?: string | null; reads_back?: string[] } | null; reason_code?: string; facts?: Record<string, unknown> } | null;

/** The stand-in model, as the rules book now teaches: the exit card from the letter, its facts in the letter's words. */
function letterModel(sentence: string, reason?: { said: string; reason: string }, account?: string) {
  return loopStandIn((view): LoopDecision => {
    const result = lastResult(view, "propose_form") as Out;
    if (result) return { text: result.card ? "Here's the Resignation/Exit Form for **Calla**." : `refused: ${result.reason_code}` };
    return {
      tool: "propose_form",
      input: {
        template_key: "stc-exit",
        employee_name: "Calla Brisbane",
        person_evidence: evidenceFrom(view, "Calla Brisbane"),
        exit_type: "termination",
        exit_evidence: { ...evidenceFrom(view, sentence), kind: "termination_letter" },
        effective_date: "11/10/26",
        ...(reason ? { exit_reason: reason.reason, exit_reason_evidence: evidenceFrom(view, reason.said) } : {}),
        ...(account ? { what_happened: account } : {}),
      },
    };
  });
}

async function paste(t: ReplayContext, letter: string, model: ReturnType<typeof letterModel>) {
  vi.setSystemTime(new Date("2026-11-11T02:51:34Z"));
  t.directory([...STAFF, CALLA]);
  t.as("salon_director", KEARNEY);
  t.loopModel!(model);
  const thread = t.thread();
  const reply = await thread.say(letter);
  const output = model.views.flatMap((view) => view.results.filter((result) => result.tool === "propose_form")).at(-1)?.output as Out;
  return { thread, reply, output, system: model.views[0]?.system ?? "" };
}

const loopCase = (id: string, title: string, run: (t: ReplayContext) => Promise<void>): ReplayCase => ({
  id,
  title,
  report: REPORT,
  status: { open: "the loop refuses the exit card (exit_not_stated): a pasted letter is \"not a request yet\" and termination_letter is no exit_evidence kind" },
  fixFlags: [FLAG],
  async run(t) {
    /* Stand-ins replay the model's turns: they prove the gate and the rules book, so they do not run against the live model. */
    if (process.env.AGENT_LOOP_LIVE === "1") return;
    expect(t.loopOn?.(), "the loop is off in this run").toBe(true);
    await run(t);
  },
});

export const NOV29_TERMINATION_LETTER_LOOP_CASES: ReplayCase[] = [
  {
    id: "nov29-termination-letter-loop-question-is-no-letter",
    title: "guard (the loop): a question (\"is your employment terminated if <C> misses two shifts?\") or words that end no employment, quoted as a termination_letter, make no exit card, with the flag on or off",
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (process.env.AGENT_LOOP_LIVE === "1") return;
      expect(t.loopOn?.(), "the loop is off in this run").toBe(true);
      const said = "is your employment terminated if Calla Brisbane misses two shifts?";
      const { thread, reply, output } = await paste(t, said, letterModel(said));
      // Refused before the exit gate (advice_not_form: a question asks for no form), or by it: either way, no card.
      expect(output?.reason_code, `a question opened the exit card:\n${reply.content}`).toMatch(/^(?:advice_not_form|exit_not_stated)$/);
      expect(thread.proposal, `a question opened the exit card:\n${reply.content}`).toBeFalsy();
      // Not a letter's sentence at all: the exit gate itself refuses the kind (with the flag on, its own evidence code).
      const note = "Calla Brisbane, your shifts this week are cancelled.";
      const other = await paste(t, note, letterModel(note));
      expect(other.output?.reason_code, `words that end no employment opened the exit card:\n${other.reply.content}`).toBe("exit_not_stated");
      expect(other.thread.proposal, `words that end no employment opened the exit card:\n${other.reply.content}`).toBeFalsy();
    },
  },
  loopCase(
    "nov29-termination-letter-loop-qa-17k",
    `17k (the loop): "${QA_LETTER}": the Resignation/Exit Form card for Calla, a termination dated the letter's effective 11/10/26, never a refusal; the rules book says a letter opens it`,
    async (t) => {
      const { thread, reply, output, system } = await paste(t, QA_LETTER, letterModel("Your employment with Sun Tan City is terminated effective 11/10/26"));
      expect(system, "the rules book does not say a pasted termination letter opens the exit form").toContain("exit_evidence kind termination_letter");
      expect(system, "the rules book still calls the letter not a request").not.toContain("a message written to the employee like \"your employment … is terminated\"");
      expect(output?.reason_code, `propose_form refused the letter:\n${reply.content}`).toBeUndefined();
      expect(thread.proposal, `no exit card for Calla Brisbane:\n${reply.content}`).toMatchObject({ templateKey: "stc-exit", employeeName: "Calla Brisbane" });
      expect(thread.proposal?.formDate, "the card is not dated the letter's effective date").toBe("2026-11-10");
      expect(output?.facts?.exit_termination, "the card is not a termination effective 11/10/26").toMatchObject({ effective: "2026-11-10" });
      expect(reply.content, `the reply refuses:\n${reply.content}`).not.toMatch(/can'?t act on this|won'?t draft/i);
    },
  ),
  loopCase(
    "nov29-termination-letter-loop-reason-and-last-day",
    "A longer pasted letter (the loop): the exit card for Calla carries the letter's facts: a termination effective 11/10/26, \"job abandonment\" as the reason, and the last day worked 11/6/26",
    async (t) => {
      const { thread, reply, output } = await paste(
        t,
        LONG_LETTER,
        letterModel(
          "your employment with Sun Tan City has been terminated effective 11/10/26",
          { said: "due to job abandonment", reason: "Job abandonment" },
          "Calla's employment with Sun Tan City has been terminated effective 11/10/26 due to job abandonment. Calla's last day worked was 11/6/26.",
        ),
      );
      expect(output?.reason_code, `propose_form refused the letter:\n${reply.content}`).toBeUndefined();
      expect(thread.proposal, `no exit card for Calla Brisbane:\n${reply.content}`).toMatchObject({ templateKey: "stc-exit", employeeName: "Calla Brisbane" });
      expect(thread.proposal?.formDate, "the card is not dated the letter's effective date").toBe("2026-11-10");
      expect(output?.facts?.exit_termination, "the card is not a termination effective 11/10/26").toMatchObject({ effective: "2026-11-10" });
      const readBack = (output?.card?.reads_back ?? []).join("\n");
      expect(readBack, `the letter's reason is not on the card:\n${readBack}`).toMatch(/job abandonment/i);
      expect(readBack, `the letter's last day worked is not on the card:\n${readBack}`).toContain("**Last Day Worked:** November 6, 2026");
    },
  ),
];
