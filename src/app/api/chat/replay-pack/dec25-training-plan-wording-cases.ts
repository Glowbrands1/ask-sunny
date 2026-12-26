import { expect, vi } from "vitest";

import { STAFF, type ReplayCase } from "./cases";
import { lastResult, loopStandIn, type LoopDecision } from "./loop-stand-in";

/**
 * ============================================================================
 * A TRAINING PLAN READS CLEANLY, AND ITS START DATE IS STILL TO COME (production chat, 24 Dec 2026)
 * ============================================================================
 *
 * The plan read "<P>'ll read/review", "side-by-side with <P>'s here" and "let <P>'s build true independence" (the name put
 * in for a pronoun, `reply-pronouns.ts`), and "start date january 4th", said in December 2026, became "January 4, 2026": the
 * rules book read every month and day with no year as the latest one already past. The words are the manager's; the
 * people are the pack's invented ones. The date case checks what the model is told; no live model runs here.
 */
const REPORT = "Daily scan, 25 Dec 2026: a training plan with the name swapped in badly, and a start date a year too early";
const EVERYWHERE = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };

const replay = (id: string, title: string, run: ReplayCase["run"]): ReplayCase => ({
  id,
  title,
  report: REPORT,
  status: "fixed",
  async run(t) {
    if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
    vi.setSystemTime(new Date("2026-12-24T01:45:00Z"));
    t.directory([...STAFF]);
    t.as("regional_manager", EVERYWHERE);
    await run(t);
  },
});

export const DEC25_TRAINING_PLAN_WORDING_CASES: ReplayCase[] = [
  replay("dec25-training-plan-name-not-garbled", "\"remy calder, moving into a new role\": the plan says \"Remy will read\", \"with Remy here\", \"let Remy build\"", async (t) => {
    t.loopModel!(loopStandIn((view): LoopDecision =>
      lastResult(view, "find_staff")
        ? { text: "Here's the plan for **Remy**.\n\nShe'll read/review the manual. The trainer should work side-by-side with her here.\n\nYou may step back during this phase to let her build true independence." }
        : { tool: "find_staff", input: { name: "Remy Calder" } },
    ));
    const reply = await t.thread().say("training plan for remy calder, moving into a salon director role,");
    expect(reply.content).toContain("Remy will read/review the manual.");
    expect(reply.content).toContain("side-by-side with Remy here.");
    expect(reply.content).toContain("to let Remy build true independence.");
  }),
  replay("dec25-start-date-next-january", "\"start date january 4th.\" said on Dec 23, 2026: the model is told today's date and that a date still to come is the next one", async (t) => {
    let system = "";
    t.loopModel!(loopStandIn((view): LoopDecision => {
      system = view.system;
      return { text: "Here's the plan." };
    }));
    await t.thread().say("testing this output, start date january 4th. , tsd training will be with juno paxton,");
    expect(system).toContain("2026-12-23");
    expect(system).toMatch(/still to come \(a start date, a training plan/);
  }),
];
