import { expect, vi } from "vitest";

import { hrApprovalEnabled } from "@/lib/forms/hr-approval-rules";

import { KEARNEY, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * HR'S FINALIZE IS HR'S APPROVE; HR'S OWN FORMS WAIT FOR APPROVAL (port from Ask Bubbles; HR, 11 Dec 2026; CLAUDE.md rule 2)
 * ============================================================================
 *
 * HR to the owner (names swapped for invented ones): "I finalized a CA for Saffron Pellow and it will not let me
 * approve. Please let me know when I can approve this." HR had sent a salon director's CA back, made the changes on the
 * form herself and pressed Finalize: it was finalized past approval, its state cleared, nothing recorded as approved and
 * the manager never told. Through the real chat route and the card's real POST route, with production's flags:
 *
 *   HR presses Finalize on the CA she sent back       approved by HR; the manager asks the chat and hears "Approved by HR"
 *   HR presses Finalize on her own CA                 it waits for approval; HR asks the chat and it is waiting on her
 *
 * Invented people and accounts.
 */
const REPORT =
  'HR, 11 Dec 2026: "I finalized a CA for Saffron Pellow and it will not let me approve. Please let me know when I can approve this."';
const FLAGS = ["AGENT_LOOP_ENABLED", "FORMS_HR_APPROVAL_ENABLED"];
const GLOBAL = { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] };
const HR_ACCOUNT = "hr-imogen-tallis";

const SAFFRON: DirectoryRow = {
  id: "e-saffron-pellow",
  firstName: "Saffron",
  lastName: "Pellow",
  preferredFirstName: null,
  employmentStatus: "active",
  salonIds: ["loc-0309"],
  positionName: "Tanning Consultant",
};

function hrApprover(t: ReplayContext) {
  t.addRows!("form_hr_approvers", [{ app_user_id: HR_ACCOUNT, revoked_at: null }]);
  t.addRows!("app_users", [{ id: HR_ACCOUNT, email: "hr.imogen@example.com", display_name: "Imogen", status: "active" }]);
}

/** A Corrective Action for Saffron Pellow from a card, made by whoever `t.as` is now; returns its id and row. */
async function corrective(t: ReplayContext) {
  t.directory([SAFFRON]);
  const thread = t.thread();
  t.loopModel!(loopStandIn((view) =>
    lastResult(view, "propose_form")
      ? { text: "Here's the Corrective Action Form for **Saffron Pellow**." }
      : { tool: "propose_form", input: { template_key: "dpoa", employee_id: SAFFRON.id, policy: "Standards of Conduct", what_happened: "Saffron Pellow did not open the drawer at the start of her shift on 12/10." } },
  ));
  await thread.say("write up Saffron Pellow for not opening the drawer at the start of her shift on 12/10");
  const id = await thread.create();
  const row = (t.rows?.("form_instances") ?? []).find((candidate) => candidate.id === id);
  expect(row, "the card created no form").toBeDefined();
  return { id, row: row! };
}

/** The boxes the manager fills on the card before Finalize (production requires every field). */
function fillTheRest(t: ReplayContext, id: string) {
  t.typeOnForm(id, { policy_manual_signed: "06/02/2026" });
  t.checkOnForm!(id, { warning_type: ["verbal"], payroll_deduct: ["no"] });
}

function readsHr(t: ReplayContext) {
  const model = loopStandIn((view: LoopView): LoopDecision =>
    lastResult(view, "read_hr_approvals") ? { text: "Here is where the forms are with HR." } : { tool: "read_hr_approvals", input: {} },
  );
  t.loopModel!(model);
  return () => (model.views.flatMap((view) => view.results.filter((result) => result.tool === "read_hr_approvals")).at(-1)?.output ?? {}) as Record<string, unknown>;
}

const skip = (t: ReplayContext) => !t.loopOn?.() || !hrApprovalEnabled() || !t.finalizeOnCard;

export const DEC11_HR_FINALIZE_IS_APPROVE_CASES: ReplayCase[] = [
  {
    id: "dec11-hr-finalize-on-sent-back-ca-is-approve",
    title:
      'HR sent the salon director\'s CA back, then pressed Finalize on it herself: the CA is approved by HR, and the manager asking "was my CA for Saffron approved?" hears "Approved by HR"',
    report: REPORT,
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (skip(t)) return;
      vi.setSystemTime(new Date("2026-12-11T15:40:00Z"));
      hrApprover(t);
      t.as("salon_director", KEARNEY);
      const form = await corrective(t);
      fillTheRest(t, form.id);
      const creator = String(form.row.created_by);
      // As `sendForHrApproval`, then HR's `decideHrApproval(…, "send_back")`, leave it (production's history that day).
      form.row.hr_approval_state = "changes_requested";
      form.row.hr_approval_requested_at = "2026-12-11T17:50:00Z";
      form.row.hr_approval_requested_by = creator;
      form.row.hr_approval_senders = [creator];
      form.row.hr_approval_follow_up_date = "2026-12-14";
      t.addRows!("form_hr_approval_events", [
        { instance_id: form.id, action: "submitted", actor: creator, note: null, created_at: "2026-12-11T17:50:00Z" },
        {
          instance_id: form.id,
          action: "changes_requested",
          actor: HR_ACCOUNT,
          note: "upload signed coaching in Woven and include the date she failed to open the drawer",
          created_at: "2026-12-11T18:18:00Z",
        },
      ]);
      vi.setSystemTime(new Date("2026-12-11T18:58:00Z"));

      // HR presses Finalize on the card.
      t.as("district_manager", GLOBAL, HR_ACCOUNT);
      const finalized = await t.finalizeOnCard!(form.id, { followUpDate: "2026-12-14" });
      expect(finalized.approvedByHr, "HR's Finalize was not HR's Approve").toBe(true);
      expect(form.row, "HR's Finalize did not record the approval").toMatchObject({ status: "finalized", hr_approval_state: "approved", hr_approval_decided_by: HR_ACCOUNT });

      // The manager asks; the AI reads it as approved by HR.
      t.as("salon_director", KEARNEY);
      const result = readsHr(t);
      await t.thread().say("was my CA for Saffron approved?");
      const forms = result().your_forms_with_hr as Record<string, unknown>[] | undefined;
      expect(forms, `the manager's approved form did not reach the model:\n${JSON.stringify(result())}`).toHaveLength(1);
      expect(JSON.stringify(forms![0])).toMatch(/Corrective Action Form for Saffron Pellow/);
      expect(forms![0]!.state).toBe("Approved by HR");
    },
  },
  {
    id: "dec11-hr-own-ca-waits-for-approval",
    title: 'HR writes up Saffron Pellow herself and presses Finalize: the CA waits for HR approval (no skip); HR: "what\'s waiting on me?" lists it',
    report: 'Owner, 11 Dec 2026: "have [HR] be able to approve this now pls, let remove skipping her approval when she creates it"',
    status: "fixed",
    fixFlags: FLAGS,
    async run(t) {
      if (skip(t)) return;
      vi.setSystemTime(new Date("2026-12-11T15:40:00Z"));
      hrApprover(t);
      t.as("district_manager", GLOBAL, HR_ACCOUNT);
      const form = await corrective(t);
      expect(String(form.row.created_by)).toBe(HR_ACCOUNT);
      fillTheRest(t, form.id);

      const sent = await t.finalizeOnCard!(form.id, { followUpDate: "2026-12-14" });
      expect(sent.sentToHr, "HR's own CA skipped approval").toBe(true);
      expect(form.row).toMatchObject({ status: "draft", hr_approval_state: "pending" });

      const result = readsHr(t);
      await t.thread().say("what's waiting on me?");
      const seen = JSON.stringify(result());
      expect(seen, `HR's own CA is not waiting on HR:\n${seen}`).toMatch(/Corrective Action Form for Saffron Pellow/);
    },
  },
];
