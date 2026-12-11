import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * AN MSB CA STARTS "FOR THE MONTH OF ___ AND YEAR ___" (HR, 9 Dec 2026; CLAUDE.md §2)
 * ============================================================================
 *
 * HR, in the 9 Dec 2026 meeting, word for word: "on the must-see behavior, when they describe the offense, They always
 * need to put in for the month of blank and the year. So we know what What the timeframe was for this measured
 * performance. So Instead of relying on our team to always fill it in, if the template for the must-see behavior CA
 * would always start with Like a blank. You know, for the month of blank and year blank."
 *
 * In production the MSB CA's Observed line names the month before the form's date ("For November 2026,"): the month is
 * worked out, never asked. MSB_MONTH_YEAR_ASKED_ENABLED (`msb-month-year.ts`, default off until HR has seen a screenshot)
 * asks the month and year first, fills the blanks only from the manager's words, and keeps "___" on the form until then.
 * The employee is invented (Remy Calder is on the replay roster).
 */
const REPORT = `HR, 9 Dec 2026: "if the template for the must-see behavior CA would always start with Like a blank. You know, for the month of blank and year blank"; invented employee`;
const FLAG = "MSB_MONTH_YEAR_ASKED_ENABLED";
const ASKED = "MSB CA for Remy Calder. PPTA final 8 co avg 12. LPSVA final 7 co avg 11. UPTA final 9 co avg 14. Spa final 6% company average 14%.";
/** What a drafter does unprompted: works the month out from the form's date. Never kept with the flag on. */
const DRAFTED = "Observed: For November 2026, Remy was below the company average.\n\nExpectation: Remy meets the company average.\n\nGoing Forward: Remy follows the Must See Behaviors.";

type Staff = { matches?: { employee_id: string }[] } | null;

function fromTemplate(output: unknown): { ask_exactly?: string | null; filled?: { key: string; value: string }[] } | null {
  const record = (output ?? null) as Record<string, unknown> | null;
  const found = (record?.from_template ?? (record?.card as Record<string, unknown> | undefined)?.from_template) as
    | { ask_exactly?: string | null; filled?: { key: string; value: string }[] }
    | undefined;
  return found ?? null;
}

/** The stand-in proposes the MSB CA on every manager turn and repeats the card's ask_exactly. */
function msbStandIn(t: ReplayContext) {
  const model = loopStandIn((view: LoopView): LoopDecision => {
    const staff = lastResult(view, "find_staff") as Staff;
    if (!staff) return { tool: "find_staff", input: { name: "Remy Calder" } };
    const turns = view.turns.filter((turn) => turn.role === "user").length;
    const proposed = view.results.filter((result) => result.tool === "propose_form").length;
    if (proposed < turns) {
      return { tool: "propose_form", input: { template_key: "msb-ca", employee_id: staff.matches?.[0]?.employee_id, warning_level: "verbal" } };
    }
    const asked = fromTemplate(lastResult(view, "propose_form"))?.ask_exactly;
    return { text: asked ? `Here's the MSB CA for **Remy**. ${asked}` : "Here's the MSB CA for **Remy**." };
  });
  t.loopModel!(model);
  return model;
}

function lastFromTemplate(model: ReturnType<typeof loopStandIn>) {
  const outputs = model.views.flatMap((view) => view.results.filter((result) => result.tool === "propose_form").map((result) => result.output));
  return fromTemplate(outputs.at(-1));
}

async function start(t: ReplayContext) {
  if (!t.loopOn?.()) throw new Error("needs AGENT_LOOP_ENABLED (on in production)");
  vi.setSystemTime(new Date("2026-12-04T16:00:00Z"));
  t.directory([...STAFF]);
  t.as("salon_director", KEARNEY);
}

export const DEC9_HR_MSB_MONTH_YEAR_CASES: ReplayCase[] = [
  {
    id: "dec9-hr-msb-month-year-asked-first",
    title: `"${ASKED}": the card asks the month and year first, and its Observed line reads "For the month of ___ and year ___", never the month before the form's date`,
    report: REPORT,
    // Changed on purpose: was open in production; MSB_MONTH_YEAR_ASKED_ENABLED is on there since 11 Dec 2026 (owner: "finish this end to end").
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      await start(t);
      const model = msbStandIn(t);
      const thread = t.thread();
      const reply = await thread.say(ASKED);
      expect(thread.proposal, `no MSB CA card:\n${reply.content}`).toMatchObject({ templateKey: "msb-ca" });
      const read = lastFromTemplate(model);
      expect(read?.ask_exactly ?? "", JSON.stringify(read).slice(0, 800)).toMatch(/^1\. The month and year these scores are for/);
      expect(reply.content).toMatch(/The month and year these scores are for/);
      const observed = read?.filled?.find((row) => row.key === "observation")?.value ?? "";
      expect(observed).toMatch(/^Observed: For the month of ___ and year ___, Remy Calder was below the company average on PPTA, LPSVA, UPTA and Spa %\.$/);
    },
  },
  {
    id: "dec9-hr-msb-month-year-answer-fills-the-blanks",
    title: `"${ASKED}", then "November 2026", then Create: Observed reads "For the month of November and year 2026", whatever month the drafter wrote`,
    report: REPORT,
    // Changed on purpose: was open in production; MSB_MONTH_YEAR_ASKED_ENABLED is on there since 11 Dec 2026 (owner: "finish this end to end").
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      await start(t);
      const model = msbStandIn(t);
      const thread = t.thread();
      await thread.say(ASKED);
      await thread.say("November 2026");
      expect(lastFromTemplate(model)?.ask_exactly ?? "", "the month and year were asked again after the manager gave them").not.toMatch(/month and year|The year for/);
      t.draftWrites({ observation: DRAFTED.replace("November 2026", "October 2026") }, {});
      const id = await thread.create();
      const observation = t.values(id).observation ?? "";
      expect(observation, observation).toMatch(/^Observed: For the month of November and year 2026, Remy(?: Calder)? was below the company average on PPTA, LPSVA, UPTA and Spa %\./);
      expect(observation).not.toMatch(/October 2026|For November 2026/);
    },
  },
  {
    id: "dec9-hr-msb-month-year-blank-until-given",
    title: `"${ASKED}", then Create with no month given: the form keeps "For the month of ___ and year ___", and the drafter's "For November 2026" is not saved`,
    report: REPORT,
    // Changed on purpose: was open in production; MSB_MONTH_YEAR_ASKED_ENABLED is on there since 11 Dec 2026 (owner: "finish this end to end").
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      await start(t);
      msbStandIn(t);
      const thread = t.thread();
      await thread.say(ASKED);
      t.draftWrites({ observation: DRAFTED }, {});
      const id = await thread.create();
      const observation = t.values(id).observation ?? "";
      expect(observation, observation).toMatch(/^Observed: For the month of ___ and year ___, /);
      expect(observation).not.toMatch(/November 2026/);
    },
  },
];
