import { expect, vi } from "vitest";

import { caLevelCheckEnabled } from "@/lib/forms/ca-level-check";
import { hrApprovalEnabled } from "@/lib/forms/hr-approval-rules";

import { KEARNEY, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * THE LEVEL CHECK ON A CORRECTIVE ACTION WAITING FOR HR (HR meeting, 9 Dec 2026; Pau, 11 Dec 2026)
 * ============================================================================
 *
 * HR, 9 Dec 2026, on her spreadsheet: "they had one 2 months ago, so what they're submitting in Sunny as a verbal really
 * should be a written." Pau, 11 Dec 2026: "yes i want" (flag it when HR reviews a CA), "should always reference to the
 * Sheet". CA_LEVEL_CHECK_ENABLED: HR asks what is waiting for them, and each Corrective Action comes with what HR's
 * tracking sheet and the forms on file show for that person, flagged when its level is not above the latest step.
 * The employee, the HR account and the sheet's lines are invented.
 */
const REPORT = `HR, 9 Dec 2026: "they had one 2 months ago, so what they're submitting in Sunny as a verbal really should be a written"; Pau, 11 Dec 2026: "should always reference to the Sheet"; invented people`;
const FLAGS = ["AGENT_LOOP_ENABLED", "FORMS_HR_APPROVAL_ENABLED", "CA_LEVEL_CHECK_ENABLED"];
const GLOBAL = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };
const HR_ACCOUNT = "hr-quenby-marsh";
const NAME = "Corvina Ashgrove";
const CORVINA: DirectoryRow = { id: "e-corvina-ashgrove", firstName: "Corvina", lastName: "Ashgrove", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const ASKED = "what's waiting on me?";

/** A Verbal Corrective Action for Corvina, made from a card by a Kearney salon director and sent to HR on 9 Dec. */
async function verbalSentToHr(t: ReplayContext): Promise<string> {
  vi.setSystemTime(new Date("2026-12-09T16:00:00Z"));
  t.directory([CORVINA]);
  t.as("salon_director", KEARNEY);
  const thread = t.thread();
  t.loopModel!(loopStandIn((view) =>
    lastResult(view, "propose_form")
      ? { text: `Here's the Corrective Action Form for **${NAME}**.` }
      : { tool: "propose_form", input: { template_key: "dpoa", employee_id: CORVINA.id, policy: "Attendance", what_happened: `${NAME} was late to her shift.` } },
  ));
  await thread.say(`verbal ca for ${NAME}, late to her shift`);
  const id = await thread.create();
  const row = (t.rows?.("form_instances") ?? []).find((candidate) => candidate.id === id);
  expect(row, "the card created no form").toBeDefined();
  t.checkOnForm!(id, { warning_type: ["verbal"] });
  row!.hr_approval_state = "pending";
  row!.hr_approval_requested_at = "2026-12-09T15:00:00Z";
  t.addRows!("form_hr_approvers", [{ app_user_id: HR_ACCOUNT, revoked_at: null }]);
  return id;
}

/** Her line on HR's tracking spreadsheet: a Verbal two months earlier, from before the app. */
function verbalOnTheSheet(t: ReplayContext): void {
  t.addRows!("hr_tracking_records", [
    {
      id: "hr-sheet-c1", kind: "corrective_action", employee_name: NAME, employee_name_folded: "corvina ashgrove", location: "kearney",
      record_date: "2026-10-06", decided_date: "2026-10-07", level: "verbal", summary: "verbal - attendance, late 3 times", notes: null,
      details: null, source_sheet: "CA's", source_row: 40, import_batch: "test",
    },
  ]);
}

async function hrAsks(t: ReplayContext): Promise<Record<string, unknown>[]> {
  t.as("district_manager", GLOBAL, HR_ACCOUNT);
  const model = loopStandIn((view: LoopView): LoopDecision =>
    lastResult(view, "read_hr_approvals") ? { text: "Here is what is waiting for you." } : { tool: "read_hr_approvals", input: {} },
  );
  t.loopModel!(model);
  await t.thread().say(ASKED);
  const output = (model.views.flatMap((view) => view.results.filter((result) => result.tool === "read_hr_approvals")).at(-1)?.output ?? {}) as Record<string, unknown>;
  return (output.waiting_for_you ?? []) as Record<string, unknown>[];
}

export const DEC11_CA_LEVEL_CHECK_CASES: ReplayCase[] = [
  {
    id: "dec11-ca-level-check-verbal-after-a-verbal-on-the-sheet-is-flagged",
    title: `HR: "${ASKED}" with a Verbal CA for ${NAME} waiting, and a Verbal two months earlier on HR's tracking sheet: the form comes with a flag that it should be a Written`,
    report: REPORT,
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (!t.loopOn?.() || !hrApprovalEnabled()) return;
      await verbalSentToHr(t);
      verbalOnTheSheet(t);
      const waiting = await hrAsks(t);
      expect(waiting, "the form waiting for HR did not reach the model").toHaveLength(1);
      const check = waiting[0]!.level_check as { flag?: string; summary?: string } | undefined;
      if (!caLevelCheckEnabled()) {
        expect(check, "the level check reached the model with CA_LEVEL_CHECK_ENABLED off").toBeUndefined();
        return;
      }
      expect(check?.flag, `no level flag reached the model:\n${JSON.stringify(waiting[0]).slice(0, 800)}`).toBe(
        `${NAME} had a Verbal Warning on 10/06/2026 (HR's tracking sheet). This form is a Verbal Warning; by the steps it should be a Written Warning.`,
      );
    },
  },
  {
    id: "dec11-ca-level-check-always-says-the-sheet-was-checked",
    title: `HR: "${ASKED}" with a Verbal CA for ${NAME} waiting and nothing earlier: no flag, and the form still says HR's tracking sheet was checked`,
    report: REPORT,
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (!t.loopOn?.() || !hrApprovalEnabled() || !caLevelCheckEnabled()) return;
      await verbalSentToHr(t);
      const waiting = await hrAsks(t);
      const check = waiting[0]?.level_check as { flag?: string; summary?: string } | undefined;
      expect(check?.flag).toBeUndefined();
      expect(check?.summary).toBe(`Checked HR's tracking sheet and the forms on file: no earlier corrective action for ${NAME} in the last 12 months.`);
    },
  },
];
