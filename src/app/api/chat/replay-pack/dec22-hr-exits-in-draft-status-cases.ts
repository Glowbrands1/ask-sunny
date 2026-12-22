import { expect, vi } from "vitest";

import { hrApprovalEnabled } from "@/lib/forms/hr-approval-rules";

import { KEARNEY, type ReplayCase, type ReplayContext } from "./cases";
import { lastResult, loopStandIn, type LoopDecision, type LoopView } from "./loop-stand-in";

/**
 * EXITS WAITING FOR HR THAT READ "DRAFT" (HR, 22 Dec 2026; CLAUDE.md §2 and §5). HR: "There are 2 … exits in draft status
 * and therefore I can't approve them." They were waiting for HR's approval; Form Monitoring's list said only "draft". The
 * row now says so (`hrRowStateFor`, monitoring-table.dom.test.tsx). Asked in the chat, the AI must be given both forms as
 * waiting for this approver, so it never agrees that they cannot be approved. Every person is invented.
 */
const ASKED = "There are 2 exits in draft status and therefore I can't approve them. Can you change their status so I can approve them?";
const HR_ACCOUNT = "hr-corwin-ashby";
const SENDER = "mgr-ilsabet-varro";
const NAMES = ["Corwen Aldous", "Rosalind Tetherby"];

function waitingExits(t: ReplayContext): void {
  NAMES.forEach((name, index) =>
    (t.forms() as Record<string, unknown>[]).push({
      id: `exit-waiting-${index}`, ...t.templateIds!("stc-exit"), template_name: "Resignation/Exit Form", variant_key: null, employee_name: name, employee_role: null,
      location_id: KEARNEY.primaryAreaId, location_name: "NE Kearney", created_by: SENDER, created_by_role: "salon_director", source: "ask_sunny",
      status: "draft", form_date: "2026-12-21", follow_up_date: null, followed_up_at: null, followed_up_by: null, finalized_at: null, archived_at: null,
      revises_instance_id: null, hr_approval_state: "pending", hr_approval_requested_by: SENDER, hr_approval_requested_at: `2026-12-21T19:${index}0:00Z`,
      hr_approval_senders: [SENDER], follow_up_owner: null, created_at: "2026-12-21T19:00:00Z", updated_at: "2026-12-21T19:00:00Z",
    }),
  );
  t.addRows!("form_hr_approvers", [{ app_user_id: HR_ACCOUNT, revoked_at: null }]);
  t.addRows!("app_users", [{ id: HR_ACCOUNT, email: "hr.corwin@example.com", display_name: "Corwin", status: "active" }]);
}

export const DEC22_HR_EXITS_IN_DRAFT_STATUS_CASES: ReplayCase[] = [
  {
    id: "dec22-hr-exits-in-draft-status",
    title: "HR says 2 exits are in draft and can't be approved: read_hr_approvals gives both as waiting for this approver",
    report: `HR, 22 Dec 2026: "${ASKED}" (names and company left out)`,
    status: "fixed",
    fixFlags: ["AGENT_LOOP_ENABLED", "FORMS_HR_APPROVAL_ENABLED"],
    async run(t) {
      if (!t.loopOn?.() || !hrApprovalEnabled()) return;
      vi.setSystemTime(new Date("2026-12-22T16:30:00Z"));
      waitingExits(t);
      t.as("district_manager", { level: "global", primaryAreaId: null, alsoCoversAreaIds: [] }, HR_ACCOUNT);
      const model = loopStandIn((view: LoopView): LoopDecision =>
        lastResult(view, "read_hr_approvals") ? { text: "Both are waiting for your approval." } : { tool: "read_hr_approvals", input: {} },
      );
      t.loopModel!(model);
      await t.thread().say(ASKED);
      const output = (model.views.flatMap((view) => view.results.filter((result) => result.tool === "read_hr_approvals")).at(-1)?.output ?? {}) as Record<string, unknown>;
      const waiting = (output.waiting_for_you ?? []) as Record<string, unknown>[];
      expect(waiting, JSON.stringify(output).slice(0, 600)).toHaveLength(2);
      for (const name of NAMES) expect(JSON.stringify(waiting)).toContain(name);
    },
  },
];
