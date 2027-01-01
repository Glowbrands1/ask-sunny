import { expect, vi } from "vitest";

import { hrApprovalEnabled } from "@/lib/forms/hr-approval-rules";

import { KEARNEY, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * A DISTRICT MANAGER READS AND EDITS THE CORRECTIVE ACTIONS HR HAS (1 Jan 2027; CLAUDE.md §2 and §5)
 * ============================================================================
 *
 * A District Manager's report: "I noticed I am unable to view CA's unless they have already been finalized. This prevents
 * me from viewing them prior to HR if any edits need done." Pau: "ALL district manager should see". The AI follows the
 * forms page: the District Managers of the form's salon read where it stands (find_past_forms' hr_status,
 * read_hr_approvals' list) and may change it from chat; another district's read and change nothing. Invented people.
 */
const REPORT = `District Manager, 31 Dec 2026: "I am unable to view CA's unless they have already been finalized. This prevents me from viewing them prior to HR if any edits need done." Pau, 1 Jan 2027: "ALL district manager should see"; invented people`;
const DRAFT_REPORT = `District Manager, 1 Jan 2027: "I'm unable to view CAs unless they have already been finalized. This prevents me from viewing them prior to HR if any edits need done."; invented people`;
const FLAGS = ["AGENT_LOOP_ENABLED", "FORMS_HR_APPROVAL_ENABLED"];
const HR_ACCOUNT = "hr-wren-oakfield";
const HR_NOTE = "Add the time he clocked in.";
const NAME = "Peregrine Ashdown";
const PEREGRINE: DirectoryRow = { id: "e-peregrine-ashdown", firstName: "Peregrine", lastName: "Ashdown", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const ELSEWHERE = { level: "salon", primaryAreaId: "loc-0306", alsoCoversAreaIds: [] };

/** A Corrective Action a Salon Director created from a card, now with HR. */
async function withHr(t: ReplayContext, state: "pending" | "changes_requested" | null): Promise<string> {
  vi.setSystemTime(new Date("2026-12-31T16:00:00Z"));
  t.directory([PEREGRINE]);
  t.as("salon_director", KEARNEY);
  const thread = t.thread();
  t.loopModel!(loopStandIn((view) =>
    lastResult(view, "propose_form")
      ? { text: `Here's the Corrective Action Form for **${NAME}**.` }
      : { tool: "propose_form", input: { template_key: "dpoa", employee_id: PEREGRINE.id, policy: "Attendance", what_happened: `${NAME} was late to his shift.` } },
  ));
  await thread.say(`write up ${NAME} for being late to his shift`);
  const id = await thread.create();
  const row = (t.rows?.("form_instances") ?? []).find((candidate) => candidate.id === id);
  expect(row, "the card created no form").toBeDefined();
  // As `sendForHrApproval` and HR's send-back leave it: still a draft.
  // null: saved and never sent.
  row!.hr_approval_state = state;
  row!.hr_approval_requested_at = state ? "2026-12-30T15:00:00Z" : null;
  t.addRows!("form_hr_approvers", [{ app_user_id: HR_ACCOUNT, revoked_at: null }]);
  t.addRows!("app_users", [{ id: HR_ACCOUNT, email: "hr.wren@example.com", display_name: "Wren", status: "active" }]);
  if (state === "changes_requested") {
    t.addRows!("form_hr_approval_events", [{ id: "ev-1", instance_id: id, action: "changes_requested", actor: HR_ACCOUNT, note: HR_NOTE, created_at: "2026-12-30T18:00:00Z" }]);
  }
  return id!;
}

const ready = (t: ReplayContext) => Boolean(t.loopOn?.()) && hrApprovalEnabled();

async function asks(t: ReplayContext, scope: unknown, tool: "find_past_forms" | "read_hr_approvals", question: string, role = "district_manager"): Promise<Record<string, unknown>> {
  t.as(role, scope, role === "regional_manager" ? "rm-yarrow-finch" : scope === ELSEWHERE ? "dm-tansy-holloway" : "dm-bramble-sexton");
  const model = loopStandIn((view: LoopView): LoopDecision =>
    lastResult(view, tool)
      ? { text: "Here is what I can see." }
      : { tool, input: tool === "find_past_forms" ? { employee_name: NAME, forms_on_file_evidence: evidenceFrom(view, NAME) } : {} },
  );
  t.loopModel!(model);
  await t.thread().say(question);
  return (model.views.flatMap((view) => view.results.filter((result) => result.tool === tool)).at(-1)?.output ?? {}) as Record<string, unknown>;
}

export const JAN1_DM_CA_WITH_HR_CASES: ReplayCase[] = [
  {
    id: "jan1-dm-ca-with-hr-find-past-forms",
    title: `a District Manager asks "does ${NAME} have any CAs?" while HR has one: find_past_forms gives it with where it stands; another district's gets none`,
    report: REPORT,
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (!ready(t)) return;
      await withHr(t, "pending");
      const mine = await asks(t, KEARNEY, "find_past_forms", `does ${NAME} have any CAs?`);
      const forms = (mine.forms ?? []) as Record<string, unknown>[];
      expect(forms, JSON.stringify(mine).slice(0, 600)).toHaveLength(1);
      expect(forms[0]).toMatchObject({ status: "draft", hr_status: "Waiting for HR approval" });
      const theirs = await asks(t, ELSEWHERE, "find_past_forms", `does ${NAME} have any CAs?`);
      expect(theirs.forms ?? [], "another district's manager read it").toEqual([]);
    },
  },
  {
    id: "jan1-dm-ca-with-hr-which-are-with-hr",
    title: 'a District Manager asks "which CAs are with HR?": read_hr_approvals lists the ones at their salons, without HR\'s note',
    report: REPORT,
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (!ready(t)) return;
      await withHr(t, "changes_requested");
      const mine = await asks(t, KEARNEY, "read_hr_approvals", "which CAs are with HR?");
      const list = mine.corrective_actions_with_hr_at_your_salons as Record<string, unknown>[];
      expect(list, JSON.stringify(mine).slice(0, 600)).toHaveLength(1);
      expect(JSON.stringify(list[0])).toContain(`Corrective Action Form for ${NAME}`);
      expect(list[0]!.state).toBe("Sent back by HR for changes");
      expect(JSON.stringify(mine), "HR's note reached a District Manager").not.toContain(HR_NOTE);
      const theirs = await asks(t, ELSEWHERE, "read_hr_approvals", "which CAs are with HR?");
      expect(theirs.corrective_actions_with_hr_at_your_salons).toEqual([]);
    },
  },
  {
    id: "jan1-dm-ca-with-hr-edits-in-chat",
    title: `"if any edits need done": a District Manager changes the date of a CA waiting for HR from chat, it stays with HR and HR is told; another district's changes nothing`,
    report: REPORT,
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (!ready(t)) return;
      const id = await withHr(t, "pending");
      const edit = async (scope: unknown, subject: string, date: string, said: string) => {
        t.as("district_manager", scope, subject);
        const model = loopStandIn((view: LoopView): LoopDecision =>
          lastResult(view, "edit_form")
            ? { text: "Done." }
            : { tool: "edit_form", input: { instance_id: id, values: { form_date: date }, forms_on_file_evidence: evidenceFrom(view, NAME) } },
        );
        t.loopModel!(model);
        await t.thread().say(`open ${NAME}'s write up and change the date to ${said}`);
        return lastResult(model.views.at(-1)!, "edit_form") as Record<string, unknown> | undefined;
      };
      const before = t.values(id).form_date;
      const refused = await edit(ELSEWHERE, "dm-tansy-holloway", "2026-12-28", "12/28");
      expect(refused?.error, "another district's edit was not refused").toBeDefined();
      expect(t.values(id).form_date).toBe(before);
      const saved = await edit(KEARNEY, "dm-bramble-sexton", "2026-12-29", "12/29");
      expect(saved?.error, JSON.stringify(saved)).toBeUndefined();
      expect(t.values(id).form_date).toBe("2026-12-29");
      const row = (t.rows?.("form_instances") ?? []).find((candidate) => candidate.id === id);
      expect(row?.hr_approval_state, "the edit took the form away from HR").toBe("pending");
      const told = (t.rows?.("app_notifications") ?? []).filter((bell) => bell.kind === "form_hr_approval_updated");
      expect(told.map((bell) => bell.recipient_email)).toEqual(["hr.wren@example.com"]);
    },
  },
  {
    id: "jan1-dm-ca-drafts-which-are-drafts",
    title: 'a District Manager asks "which CAs are drafts at my salons?": read_hr_approvals lists the unsent ones with who created and last edited them; another district\'s get none',
    report: DRAFT_REPORT,
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (!ready(t)) return;
      await withHr(t, null);
      const mine = await asks(t, KEARNEY, "read_hr_approvals", "which CAs are drafts at my salons?");
      const list = mine.corrective_action_drafts_at_your_salons as Record<string, unknown>[];
      expect(list, JSON.stringify(mine).slice(0, 600)).toHaveLength(1);
      expect(JSON.stringify(list[0])).toContain(`Corrective Action Form for ${NAME}`);
      expect(list[0]).toMatchObject({ state: "Draft (not sent to HR)", created_by: expect.any(String), last_edited_by: expect.any(String) });
      expect(JSON.stringify(list[0]), "an account id reached the model").not.toContain("qa-manager");
      expect(mine.corrective_actions_with_hr_at_your_salons).toEqual([]);
      const theirs = await asks(t, ELSEWHERE, "read_hr_approvals", "which CAs are drafts at my salons?");
      expect(theirs.corrective_action_drafts_at_your_salons).toEqual([]);
    },
  },
  {
    id: "jan1-dm-ca-drafts-edited-in-chat-keeps-a-history",
    title: `a District Manager changes the date on ${NAME}'s draft CA in chat: it saves, stays an unsent draft, tells HR nothing, and the form's edit history says what changed`,
    report: DRAFT_REPORT,
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (!ready(t)) return;
      const id = await withHr(t, null);
      const bells = (t.rows?.("app_notifications") ?? []).length;
      t.as("district_manager", KEARNEY, "dm-bramble-sexton");
      t.loopModel!(loopStandIn((view: LoopView): LoopDecision =>
        lastResult(view, "edit_form")
          ? { text: "Changed the date." }
          : { tool: "edit_form", input: { instance_id: id, values: { form_date: "2026-12-29" }, forms_on_file_evidence: evidenceFrom(view, NAME) } },
      ));
      await t.thread().say(`change the date on ${NAME}'s CA to 12/29`);
      const row = (t.rows?.("form_instances") ?? []).find((candidate) => candidate.id === id);
      expect(row).toMatchObject({ form_date: "2026-12-29", status: "draft", hr_approval_state: null });
      expect((t.rows?.("app_notifications") ?? []).length, "somebody was notified").toBe(bells);
      const kept = (t.rows?.("form_instance_events") ?? []).filter((event) => event.instance_id === id && (event.detail as { via?: string } | null)?.via === "review_edit");
      expect(kept, "the District Manager's change is not in the edit history").toHaveLength(1);
      expect(kept[0]!.actor).toBe("dm-bramble-sexton");
      expect(JSON.stringify(kept[0]!.detail)).toContain("12");
    },
  },
  {
    id: "jan1-dm-ca-drafts-does-this-person-have-one",
    title: `a District Manager asks "does ${NAME} have a draft CA?": find_past_forms gives it as "Draft (not sent to HR)"; a Regional Manager and another district's get none`,
    report: DRAFT_REPORT,
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (!ready(t)) return;
      await withHr(t, null);
      const question = `does ${NAME} have a draft CA?`;
      const mine = await asks(t, KEARNEY, "find_past_forms", question);
      expect(mine.forms, JSON.stringify(mine).slice(0, 600)).toMatchObject([{ status: "draft", hr_status: "Draft (not sent to HR)", created_by: expect.any(String) }]);
      expect((await asks(t, ELSEWHERE, "find_past_forms", question)).forms ?? []).toEqual([]);
      expect((await asks(t, KEARNEY, "find_past_forms", question, "regional_manager")).forms ?? [], "a Regional Manager read the draft").toEqual([]);
    },
  },
];
