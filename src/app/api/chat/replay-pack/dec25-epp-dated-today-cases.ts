import { expect, vi } from "vitest";

import { STAFF, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * AN EPP IS DATED THE DAY IT IS WRITTEN, NEVER THE TRAINING'S START DATE (production chat, 24 Dec 2026)
 * ============================================================================
 *
 * "start date january 4th" was the training plan's; the model passed it as the date of the EPP, and the card, written on
 * 23 Dec 2026, was dated 01/04/2027. Pau, 25 Dec 2026: date the EPP the day it is written unless the manager gives a
 * date for the form itself, and keep the training start date inside the plan. The words are the manager's; the people
 * are the pack's invented ones.
 */
const REPORT = "Daily scan, 25 Dec 2026: an EPP dated the training's start date instead of the day it was written";
const EVERYWHERE = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };
const TODAY = "2026-12-23";
const said = (view: LoopView) => view.turns.filter((turn) => turn.role === "user").length;

/** The live model's calls: the plan's start date passed as the card's date. */
function chat(t: ReplayContext, date: string) {
  t.loopModel!(loopStandIn((view): LoopDecision => {
    if (said(view) < 2) return { text: "Here's the training plan." };
    return lastResult(view, "propose_form")
      ? { text: "Here's the SDIT EPP." }
      : { tool: "propose_form", input: { template_key: "sdit-epp", employee_id: "e-2", incident_date: date } };
  }));
  return t.thread();
}

const replay = (id: string, title: string, run: ReplayCase["run"]): ReplayCase => ({
  id,
  title,
  report: REPORT,
  status: "fixed",
  async run(t) {
    if (!t.loopOn?.() || process.env.AGENT_LOOP_LIVE === "1") return;
    vi.setSystemTime(new Date("2026-12-24T01:48:00Z"));
    t.directory([...STAFF]);
    t.as("regional_manager", EVERYWHERE);
    await run(t);
  },
});

export const DEC25_EPP_DATED_TODAY_CASES: ReplayCase[] = [
  replay("dec25-epp-start-date-is-not-form-date", "\"start date january 4th.\" then the SDIT EPP: the card is dated the day it is written", async (t) => {
    const thread = chat(t, "2027-01-04");
    await thread.say("testing this output, start date january 4th. , tsd training for remy calder");
    const reply = await thread.say("start the SDIT EPP for remy calder");
    expect(thread.proposal, reply.content).toMatchObject({ templateKey: "sdit-epp", employeeName: "Remy Calder" });
    expect(thread.proposal?.formDate ?? TODAY).toBe(TODAY);
  }),
  replay("dec25-epp-date-given-to-the-form-kept", "Control: \"date the form 12/20/2026\" dates the SDIT EPP 12/20, whatever the start date", async (t) => {
    const thread = chat(t, "2027-01-04");
    await thread.say("testing this output, start date january 4th. , tsd training for remy calder");
    const reply = await thread.say("start the SDIT EPP for remy calder, date the form 12/20/2026");
    expect(thread.proposal?.formDate, reply.content).toBe("2026-12-20");
  }),
];
