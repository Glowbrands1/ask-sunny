import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * A RESIGNATION DATE IS NOT A NOTICE DATE (port from Ask Bubbles e5472d016; its QA's 17j live test, 12 Nov 2026;
 * EXIT_NOTICE_STATED_ONLY_ENABLED)
 * ============================================================================
 *
 * "exit form for <A>, she resigned 11/8 …" printed "Date that notice was given: November 8" though the manager gave only
 * the resignation date: "resigned" is a notice-given cue in the exit form's date reader (`forms/exit-facts.ts`). On the
 * tool loop production runs, that reader writes the exit card's date lines (propose_form's exit_dates and the card's
 * read-back), so the card said a notice date the manager never gave. The tester's wording; the person is the pack's
 * invented Marnie Holloway.
 */
const FLAG = "EXIT_NOTICE_STATED_ONLY_ENABLED";
const REPORT = "Ask Bubbles' QA, 17j live test, 12 Nov 2026 (EXIT_NOTICE_STATED_ONLY); ported; invented person";
const NOTICE_LINE = /Date that notice was given:\*\* November 8/;

/** The live model: the exit card for the person the manager named, as a resignation, then a short reply. */
function exitModel() {
  return loopStandIn((view: LoopView): LoopDecision => {
    if (lastResult(view, "propose_form")) return { text: "Here's the Resignation/Exit Form for **Marnie**." };
    return {
      tool: "propose_form",
      input: { template_key: "stc-exit", employee_id: "e-1", exit_type: "resignation", exit_evidence: { ...evidenceFrom(view, "exit form for Marnie Holloway"), kind: "asks_for_exit_form" } },
    };
  });
}

async function exitCard(t: ReplayContext, said: string) {
  vi.setSystemTime(new Date("2026-11-12T16:00:00Z"));
  t.directory([...STAFF]);
  t.as("salon_director", KEARNEY);
  const model = exitModel();
  t.loopModel!(model);
  const thread = t.thread();
  const reply = await thread.say(said);
  const proposed = model.views.flatMap((view) => view.results.filter((result) => result.tool === "propose_form")).map((result) => result.output);
  const exitDates = proposed.flatMap((output) => ((output.facts as { exit_dates?: string[] } | undefined)?.exit_dates ?? []));
  const readBack = ((thread.proposal as { exitReadBack?: string[] } | null)?.exitReadBack ?? []).join("\n");
  return { thread, reply, exitDates: exitDates.join("\n"), readBack };
}

export const NOV12_17J_EXIT_NOTICE_STATED_ONLY_CASES: ReplayCase[] = [
  {
    id: "nov12-17j-resigned-date-is-not-notice-date",
    title: "17j (the tool loop): \"exit form for <A>, she resigned 11/8\": the card's Resignation Date is November 8, and no \"Date that notice was given\" line",
    report: REPORT,
    status: { open: "the exit card says \"Date that notice was given: November 8\"" },
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.()) return;
      const { thread, reply, exitDates, readBack } = await exitCard(t, "exit form for Marnie Holloway, she resigned 11/8");
      expect(thread.proposal?.templateKey, `no exit card:\n${reply.content}`).toBe("stc-exit");
      expect(exitDates, `propose_form's exit_dates date the notice from the resignation date:\n${exitDates}`).not.toMatch(NOTICE_LINE);
      expect(exitDates, `the Resignation Date is lost:\n${exitDates}`).toMatch(/Resignation Date:\*\* November 8/);
      expect(readBack, `the card dates the notice from the resignation date:\n${readBack}`).not.toMatch(NOTICE_LINE);
      expect(reply.content, `the reply dates the notice from the resignation date:\n${reply.content}`).not.toMatch(/notice was given[^\n]*November 8/i);
      const id = await thread.create();
      expect(t.values(id).notice_given_date ?? "", "the saved notice date").toBe("");
    },
  },
  {
    id: "nov12-17j-stated-notice-still-dated",
    title: "guard (the tool loop): \"exit form for <A>, she gave two weeks notice on 11/8\" still dates the notice on the card",
    report: `${REPORT} (the stated-notice guard)`,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.()) return;
      const { thread, reply, exitDates } = await exitCard(t, "exit form for Marnie Holloway, she gave two weeks notice on 11/8");
      expect(thread.proposal?.templateKey, `no exit card:\n${reply.content}`).toBe("stc-exit");
      expect(exitDates, `the stated notice date is lost:\n${exitDates}`).toMatch(NOTICE_LINE);
    },
  },
];
