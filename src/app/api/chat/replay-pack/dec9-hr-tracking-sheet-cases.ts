import { expect, vi } from "vitest";

import { hrApprovalEnabled } from "@/lib/forms/hr-approval-rules";
import { HR_TRACKING_SHEET_EMAILS } from "@/lib/forms/hr-tracking-viewers";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * HR'S TRACKING SPREADSHEET REACHES THE MODEL, FOR HR ONLY (HR, 9 Dec 2026; CLAUDE.md §2 and §5)
 * ============================================================================
 *
 * HR, in the 9 Dec meeting: "If they're saying it should be a verbal, I look for that employee's name in my spreadsheet
 * to see, oh, did they have any other corrective actions? ... they had one 2 months ago, so what they're submitting in
 * Sunny as a verbal really should be a written." Pau: "are you able to send me that spreadsheet so that I could upload
 * that in Sunny and Bubbles so that they can reference to it". The spreadsheet is loaded into `hr_tracking_records`
 * (HR uploads it on Form Monitoring); find_past_forms returns a person's lines as `hr_tracking_sheet`, for HR approvers and
 * administrators. Before this, the lookup returned only the forms on file, and the verbal HR tracked in October was
 * invisible. A Salon Director's lookup gets no spreadsheet lines (they hold HR's notes). Every person is invented.
 */
const REPORT = `HR, 9 Dec 2026: "did they have any other corrective actions?" (her spreadsheet); Pau: "so that they can reference to it"; invented person`;
const FLAGS = ["AGENT_LOOP_ENABLED", "FORMS_HR_APPROVAL_ENABLED"];
const HR_ACCOUNT = "hr-quenby-ashgrove";
const GLOBAL = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };
const NAME = "Wrenna Holloway";
const WRENNA: DirectoryRow = { id: "e-wrenna-holloway", firstName: "Wrenna", lastName: "Holloway", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const ASKED = `did ${NAME} have any other corrective actions?`;

/** Her lines on HR's spreadsheet: a verbal in October (before the app), and someone else's written. */
function onTheSheet(t: ReplayContext): void {
  t.addRows!("hr_tracking_records", [
    {
      id: "hr-sheet-1", kind: "corrective_action", employee_name: NAME, employee_name_folded: "wrenna holloway", location: "kearney",
      record_date: "2026-10-06", decided_date: "2026-10-07", level: "verbal", summary: "verbal - attendance, late 3 times", notes: "emailed the SD 10-7",
      details: "In MG: x", source_sheet: "CA's", source_row: 12, import_batch: "test",
    },
    {
      id: "hr-sheet-2", kind: "corrective_action", employee_name: "Thessaly Brook", employee_name_folded: "thessaly brook", location: "kearney",
      record_date: "2026-10-09", decided_date: null, level: "written", summary: "written - dress code", notes: null,
      details: null, source_sheet: "CA's", source_row: 13, import_batch: "test",
    },
  ]);
}

function asks(t: ReplayContext) {
  const model = loopStandIn((view: LoopView) =>
    lastResult(view, "find_past_forms")
      ? { text: "Here is what is on file." }
      : { tool: "find_past_forms", input: { employee_name: NAME, forms_on_file_evidence: evidenceFrom(view, NAME) } },
  );
  t.loopModel!(model);
  return () => (model.views.flatMap((view) => view.results.filter((result) => result.tool === "find_past_forms")).at(-1)?.output ?? {}) as Record<string, unknown>;
}


const ONLY_THEM = `Pau, 10 Dec 2026, on the spreadsheet panel: "make sure its only visible to those people in both apps"`;

/** The replay's sign-in is qa-manager@example.test; HR_TRACKING_SHEET_EMAILS is set for this case only. */
async function withViewerList<T>(list: string, run: () => Promise<T>): Promise<T> {
  const before = process.env[HR_TRACKING_SHEET_EMAILS];
  process.env[HR_TRACKING_SHEET_EMAILS] = list;
  try {
    return await run();
  } finally {
    if (before === undefined) delete process.env[HR_TRACKING_SHEET_EMAILS];
    else process.env[HR_TRACKING_SHEET_EMAILS] = before;
  }
}

async function hrApproverAsks(t: ReplayContext): Promise<Record<string, unknown>> {
  vi.setSystemTime(new Date("2026-12-09T16:00:00Z"));
  t.directory([...STAFF, WRENNA]);
  onTheSheet(t);
  t.addRows!("form_hr_approvers", [{ app_user_id: HR_ACCOUNT, revoked_at: null }]);
  t.as("district_manager", GLOBAL, HR_ACCOUNT);
  const result = asks(t);
  await t.thread().say(ASKED);
  return result();
}

export const DEC9_HR_TRACKING_SHEET_CASES: ReplayCase[] = [
  {
    id: "dec9-hr-tracking-sheet-hr-sees-the-earlier-verbal",
    title: `HR: "${ASKED}" — find_past_forms returns her verbal of 10/06/2026 from HR's tracking spreadsheet, apart from the forms on file, and nobody else's line`,
    report: REPORT,
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (!t.loopOn?.() || !hrApprovalEnabled()) return;
      vi.setSystemTime(new Date("2026-12-09T16:00:00Z"));
      t.directory([...STAFF, WRENNA]);
      onTheSheet(t);
      t.addRows!("form_hr_approvers", [{ app_user_id: HR_ACCOUNT, revoked_at: null }]);
      t.as("district_manager", GLOBAL, HR_ACCOUNT);
      const result = asks(t);
      await t.thread().say(ASKED);
      const output = result();
      const sheet = output.hr_tracking_sheet as { lines?: Record<string, unknown>[]; about?: string } | undefined;
      expect(sheet, `HR's tracking spreadsheet did not reach the model:\n${JSON.stringify(output).slice(0, 600)}`).toBeDefined();
      expect(sheet!.lines).toHaveLength(1);
      expect(sheet!.lines![0]).toMatchObject({ record: "corrective_action", employee: NAME, date: "10/06/2026", approved_or_effective: "10/07/2026", level: "verbal" });
      expect(JSON.stringify(sheet!.lines![0])).toContain("late 3 times");
      expect(JSON.stringify(output), "another person's line reached the model").not.toContain("Thessaly");
      expect(output.forms, "a spreadsheet line was counted as a form on file").toEqual([]);
    },
  },
  {
    id: "dec9-hr-tracking-sheet-salon-director-gets-none",
    title: `a Salon Director asking the same gets the forms on file only: no line of HR's tracking spreadsheet`,
    report: REPORT,
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (!t.loopOn?.()) return;
      vi.setSystemTime(new Date("2026-12-09T16:00:00Z"));
      t.directory([...STAFF, WRENNA]);
      onTheSheet(t);
      t.as("salon_director", KEARNEY);
      const result = asks(t);
      await t.thread().say(ASKED);
      const output = result();
      expect(output.hr_tracking_sheet, "a Salon Director was given HR's spreadsheet").toBeUndefined();
      expect(JSON.stringify(output)).not.toContain("late 3 times");
    },
  },
  {
    id: "dec10-hr-tracking-sheet-hr-approver-not-on-the-list-gets-none",
    title: `${ONLY_THEM}: an HR approver and administrator whose email is not on the list asks "${ASKED}" and gets no line of HR's spreadsheet`,
    report: ONLY_THEM,
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (!t.loopOn?.() || !hrApprovalEnabled()) return;
      const output = await withViewerList("someone.else@example.test, another.person@example.test", () => hrApproverAsks(t));
      expect(output.hr_tracking_sheet, "HR's spreadsheet reached someone who is not on the list").toBeUndefined();
      expect(JSON.stringify(output)).not.toContain("late 3 times");
    },
  },
  {
    id: "dec10-hr-tracking-sheet-on-the-list-gets-it",
    title: `${ONLY_THEM}: the same question from a sign-in on the list (any letter case) gets her verbal of 10/06/2026`,
    report: ONLY_THEM,
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (!t.loopOn?.() || !hrApprovalEnabled()) return;
      const output = await withViewerList("someone.else@example.test, QA-Manager@Example.test", () => hrApproverAsks(t));
      const sheet = output.hr_tracking_sheet as { lines?: Record<string, unknown>[] } | undefined;
      expect(sheet, "someone on the list did not get HR's spreadsheet").toBeDefined();
      expect(sheet!.lines![0]).toMatchObject({ employee: NAME, date: "10/06/2026", level: "verbal" });
    },
  },
];
