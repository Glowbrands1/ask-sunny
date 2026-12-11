import { expect, vi } from "vitest";

import { caLevelCheckEnabled } from "@/lib/forms/ca-level-check";
import { hrApprovalEnabled } from "@/lib/forms/hr-approval-rules";

import { KEARNEY, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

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

const LIVE = `Pau, 11 Dec 2026, after a live "create a verbal ca for <P>, she was late to her shift on 12/10" listed a Written Warning on file and still drafted a Verbal: "but when talking to bubble and sunny it will detect it too?? like create ca for paulyne etc, it will auto reference to colene spreadsheet?"; invented people`;
const CREATE = `create a verbal ca for ${NAME}, she was late to her shift on 12/10`;

/** Her Written Warning on file from 12/01, finalized, as saved. */
function writtenOnFile(t: ReplayContext): void {
  const ids = t.templateIds!("dpoa");
  (t.forms() as Record<string, unknown>[]).push({
    id: "ca-corvina-written", ...ids, variant_key: null, employee_role: null, location_id: KEARNEY.primaryAreaId, location_name: "NE Kearney",
    created_by: "another-manager", created_by_role: "salon_director", source: "ask_sunny", status: "finalized", follow_up_date: null, archived_at: null,
    revises_instance_id: null, template_key: "dpoa", template_name: "Corrective Action Form", employee_name: NAME, form_date: "2026-12-01",
    created_at: "2026-12-01T15:00:00Z", updated_at: "2026-12-01T15:00:00Z",
  });
  t.typeOnForm("ca-corvina-written", { observation: `${NAME} was late to open on 12/1/26.` });
  t.checkOnForm!("ca-corvina-written", { warning_type: ["written"] });
}

/** The card for CREATE, as `role` asks for it: propose_form's result, as the model is given it. */
async function asksForTheCard(t: ReplayContext, role: string, scope: unknown, subject?: string): Promise<Record<string, unknown>> {
  vi.setSystemTime(new Date("2026-12-11T15:00:00Z"));
  t.directory([CORVINA]);
  t.as(role, scope, subject);
  const model = loopStandIn((view: LoopView): LoopDecision =>
    lastResult(view, "propose_form")
      ? { text: `Here's the Corrective Action Form for **${NAME}**.` }
      : { tool: "propose_form", input: { template_key: "dpoa", employee_id: CORVINA.id, warning_level: "verbal", level_evidence: evidenceFrom(view, "create a verbal ca"), form_date: "2026-12-10", policy: "Attendance", what_happened: `${NAME} was late to her shift on 12/10.` } },
  );
  t.loopModel!(model);
  await t.thread().say(CREATE);
  return (model.views.flatMap((view) => view.results.filter((result) => result.tool === "propose_form")).at(-1)?.output ?? {}) as Record<string, unknown>;
}

/** The level check among the card's facts. */
function levelCheckOf(output: Record<string, unknown>): { flag?: string; say_exactly?: string } | undefined {
  return (output.facts as { level_check?: { flag?: string; say_exactly?: string } } | undefined)?.level_check;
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
  {
    id: "dec11-ca-level-check-card-verbal-after-a-written-on-file",
    title: `a salon director: "${CREATE}" with her Written Warning of 12/01 on file: the card's result says a Verbal is below it (leadership, HR decides), to be said before Create; the card stays a Verbal`,
    report: LIVE,
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (!t.loopOn?.() || !caLevelCheckEnabled()) return;
      writtenOnFile(t);
      const output = await asksForTheCard(t, "salon_director", KEARNEY);
      const check = levelCheckOf(output);
      expect(check?.flag, `no level flag reached the model:\n${JSON.stringify(output.facts ?? output).slice(0, 1200)}`).toBe(
        `${NAME} had a Written Warning on 12/01/2026 (on file in the app). This form is a Verbal Warning: a step beyond a Written Warning goes through leadership; HR decides.`,
      );
      expect(check?.say_exactly).toBe(check?.flag);
      expect(JSON.stringify(output.card ?? {})).toMatch(/verbal/i);
    },
  },
  {
    id: "dec11-ca-level-check-card-hr-gets-the-sheet",
    title: `HR, on the list: "${CREATE}" with a Verbal of 10/06 on HR's tracking sheet: the card's result flags it should be a Written`,
    report: LIVE,
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (!t.loopOn?.() || !caLevelCheckEnabled() || !hrApprovalEnabled()) return;
      verbalOnTheSheet(t);
      t.addRows!("form_hr_approvers", [{ app_user_id: HR_ACCOUNT, revoked_at: null }]);
      const output = await asksForTheCard(t, "district_manager", GLOBAL, HR_ACCOUNT);
      const check = levelCheckOf(output);
      expect(check?.flag, `no level flag reached the model:\n${JSON.stringify(output.facts ?? output).slice(0, 1200)}`).toBe(
        `${NAME} had a Verbal Warning on 10/06/2026 (HR's tracking sheet). This form is a Verbal Warning; by the steps it should be a Written Warning.`,
      );
    },
  },
  {
    id: "dec11-ca-level-check-card-manager-never-gets-the-sheet",
    title: `control: a salon director, "${CREATE}", with only HR's tracking sheet's Verbal: nothing from the sheet reaches the model`,
    report: LIVE,
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (!t.loopOn?.() || !caLevelCheckEnabled()) return;
      verbalOnTheSheet(t);
      const output = await asksForTheCard(t, "salon_director", KEARNEY);
      expect(levelCheckOf(output), "a level check reached a manager from HR's sheet").toBeUndefined();
      expect(JSON.stringify(output)).not.toContain("late 3 times");
    },
  },
];
