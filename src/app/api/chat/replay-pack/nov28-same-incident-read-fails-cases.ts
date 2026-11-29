import { expect, vi } from "vitest";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision } from "./loop-stand-in";

/**
 * ============================================================================
 * THE SAME-INCIDENT CHECK NEVER FAILS OPEN (audit of silent failures, 28 Nov 2026, finding 5)
 * ============================================================================
 *
 * The audit: the "already has a Corrective Action for 11/20" check read a failed read of the forms on file as "none",
 * so a second form for one incident was made with no question (the duplicate Pau reported on 24 Nov). Now, while the
 * forms on file cannot be read, propose_form makes no card and says it couldn't check (`same_incident_unchecked`), and
 * Create's last gate refuses the same way. With the read working, the card is made as before. Production's flags; the
 * manager's words and the person are invented.
 */

const FLAG = "AGENT_LOOP_ENABLED";
const REPORT = "Audit of silent failures (28 Nov 2026, finding 5): the \"same incident already on file\" guard fails open on a read error";
const ISOLDE: DirectoryRow = { id: "e-isolde-farrant", firstName: "Isolde", lastName: "Farrant", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const ASK = "verbal CA for Isolde Farrant, she was a no call no show on 11/20";
const ACCOUNT = "On 11/20 Isolde did not come in for her shift and did not call.";
const offline = process.env.AGENT_LOOP_LIVE !== "1";

function start(t: ReplayContext, seen: Record<string, unknown>[]): void {
  vi.setSystemTime(new Date("2026-11-22T18:00:00Z"));
  t.directory([...STAFF, ISOLDE]);
  t.as("salon_director", KEARNEY);
  t.loopModel!(loopStandIn((view): LoopDecision => {
    const result = lastResult(view, "propose_form");
    if (result) {
      seen.push(result);
      return { text: typeof result.ask_exactly === "string" ? result.ask_exactly : "Here's the Corrective Action Form for **Isolde Farrant**." };
    }
    return {
      tool: "propose_form",
      input: { template_key: "dpoa", employee_id: ISOLDE.id, person_evidence: evidenceFrom(view, "Isolde Farrant"), what_happened: ACCOUNT, policy: "Attendance Policy", incident_date: "2026-11-20", warning_level: "verbal", level_evidence: evidenceFrom(view, "verbal") },
    };
  }));
}

const fixed = (id: string, title: string, run: (t: ReplayContext) => Promise<void>): ReplayCase => ({
  id,
  title,
  report: REPORT,
  status: "fixed",
  fixFlags: [FLAG],
  async run(t) {
    if (!t.loopOn?.() || !offline) return;
    await run(t);
  },
});

export const NOV28_SAME_INCIDENT_READ_FAILS_CASES: ReplayCase[] = [
  fixed("nov28-same-incident-read-fails-no-card", `"${ASK}" while the forms on file cannot be read: no card is made, and the reply says it couldn't check whether Isolde already has a Corrective Action for 11/20`, async (t) => {
    const seen: Record<string, unknown>[] = [];
    start(t, seen);
    t.formsOnFileFail!();
    const thread = t.thread();
    const reply = await thread.say(ASK);
    expect(seen[0]?.reason_code, JSON.stringify(seen[0])).toBe("same_incident_unchecked");
    expect(thread.proposal, "a card was made though the same incident could not be checked").toBeNull();
    expect(reply.content).toContain("I couldn't check whether Isolde already has a Corrective Action for 11/20");
    expect(reply.content).not.toMatch(/no (?:other )?forms? on file|none on file/i);
  }),
  fixed("nov28-same-incident-read-works-control", `Control: "${ASK}" with the read working and nothing on file for 11/20: the card is made, as before`, async (t) => {
    const seen: Record<string, unknown>[] = [];
    start(t, seen);
    const thread = t.thread();
    await thread.say(ASK);
    expect(seen[0]?.reason_code, JSON.stringify(seen[0])).toBeUndefined();
    expect((thread.proposal as { employeeName?: string } | null)?.employeeName).toBe("Isolde Farrant");
  }),
];
