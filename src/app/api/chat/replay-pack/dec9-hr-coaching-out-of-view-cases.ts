import { expect, vi } from "vitest";

import { hrApprovalEnabled } from "@/lib/forms/hr-approval-rules";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * MANAGERS' COACHING FORMS ARE OUT OF HR'S FOLLOW-UP COUNTS, NOT OUT OF HR'S LOOKUP (HR, 9 Dec 2026; CLAUDE.md §2, §5)
 * ============================================================================
 *
 * HR, in the 9 Dec meeting: "The other thing, coaching forms, when the managers go in and ask Sunny and Bubbles to create
 * a coaching Can those be like removed from my view since I don't have to track them and they don't need my approval?"
 * Pau: "Yes, definitely. … I'll remove any notifications regarding coaching forms."
 *
 * FORMS_HR_COACHING_HIDDEN_ENABLED (`hr-coaching-hidden.ts`): for an HR approver who is not an administrator, the follow-up
 * queue (the Overview, the rail badge, Form Monitoring's banner and pills) leaves out other people's coaching forms, and
 * read_follow_ups reads that same queue, so the model is given the page's count. HR's own coaching and one whose
 * follow-up was handed to HR stay. find_past_forms still returns a person's coaching history to HR (progressive
 * discipline), and the manager who made them still counts them. Every person is invented.
 */
const REPORT = `HR, 9 Dec 2026: "Can those be like removed from my view since I don't have to track them and they don't need my approval?"; Pau: "Yes, definitely"; invented people`;
const FLAG = "FORMS_HR_COACHING_HIDDEN_ENABLED";
const HR_ACCOUNT = "hr-oriel-vantress";
const MANAGER = "sd-calla-brevik";
const FOLLOW_UPS = "how many follow-ups are overdue?";
const NAME = "Tamsen Orlow";
const TAMSEN: DirectoryRow = { id: "e-tamsen-orlow", firstName: "Tamsen", lastName: "Orlow", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const HISTORY = `did ${NAME} have any coaching forms?`;

/**
 * Overdue follow-ups at the salon: three Coaching Forms and one Follow-Up Coaching Form by the Salon Director, two
 * Corrective Actions by her, one coaching HR made, and one whose follow-up the Salon Director handed to HR. 8 in all;
 * HR tracks 4 of them.
 */
function onFile(t: ReplayContext): void {
  const row = (id: string, template: string, createdBy: string, extra: Record<string, unknown> = {}) => ({
    id, ...t.templateIds!(template), variant_key: null, employee_name: NAME, employee_role: null, location_id: KEARNEY.primaryAreaId, location_name: "NE Kearney",
    created_by: createdBy, created_by_role: "salon_director", source: "ask_sunny", status: "finalized", form_date: "2026-11-20",
    follow_up_date: "2026-12-01", followed_up_at: null, followed_up_by: null, finalized_at: "2026-11-20T15:00:00Z", archived_at: null,
    revises_instance_id: null, hr_approval_state: null, hr_approval_senders: [], follow_up_owner: null,
    created_at: "2026-11-20T15:00:00Z", updated_at: "2026-11-20T15:00:00Z", ...extra,
  });
  (t.forms() as Record<string, unknown>[]).push(
    row("coaching-1", "coaching", MANAGER),
    row("coaching-2", "coaching", MANAGER),
    row("coaching-3", "coaching", MANAGER),
    row("follow-up-coaching-1", "follow-up-coaching", MANAGER),
    row("ca-1", "dpoa", MANAGER),
    row("ca-2", "dpoa", MANAGER),
    row("hr-own-coaching", "coaching", HR_ACCOUNT),
    row("handed-to-hr", "coaching", MANAGER, { follow_up_owner: HR_ACCOUNT }),
  );
}

function readFollowUps(t: ReplayContext) {
  const model = loopStandIn((view: LoopView) => (lastResult(view, "read_follow_ups") ? { text: "Here are the follow-ups." } : { tool: "read_follow_ups", input: {} }));
  t.loopModel!(model);
  return () =>
    model.views.flatMap((view) => view.results.filter((result) => result.tool === "read_follow_ups")).at(-1)?.output as
      | { counts?: Record<string, number>; refused?: string; error?: string }
      | undefined;
}

function asHr(t: ReplayContext): void {
  t.addRows!("form_hr_approvers", [{ app_user_id: HR_ACCOUNT, revoked_at: null }]);
  t.as("district_manager", KEARNEY, HR_ACCOUNT);
}

export const DEC9_HR_COACHING_OUT_OF_VIEW_CASES: ReplayCase[] = [
  {
    id: "dec9-hr-coaching-out-of-view-follow-ups",
    title: `HR: "Can those be like removed from my view since I don't have to track them" — HR asks "${FOLLOW_UPS}"; read_follow_ups gives the model 4 overdue (the page's count): no manager's coaching, HR's own and the one handed to HR kept`,
    report: REPORT,
    status: "fixed", // Changed on purpose (10 Dec 2026): FORMS_HR_COACHING_HIDDEN_ENABLED is on in Vercel production and in production-flags.json, so this holds with production's flags.
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || !hrApprovalEnabled()) throw new Error("needs AGENT_LOOP_ENABLED and FORMS_HR_APPROVAL_ENABLED (both on in production)");
      vi.setSystemTime(new Date("2026-12-09T16:00:00Z"));
      t.directory([...STAFF, TAMSEN]);
      onFile(t);
      asHr(t);
      const output = readFollowUps(t);
      await t.thread().say(FOLLOW_UPS);
      const result = output();
      expect(result?.refused, JSON.stringify(result)).toBeUndefined();
      expect(result?.error, JSON.stringify(result)).toBeUndefined();
      expect(result?.counts, JSON.stringify(result).slice(0, 600)).toMatchObject({ overdue: 4 });
    },
  },
  {
    id: "dec9-hr-coaching-out-of-view-manager-still-counts-hers",
    title: `the Salon Director who made the coachings asks "${FOLLOW_UPS}" with the flag on: all 8 overdue are hers to count, coaching included`,
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.()) return;
      vi.setSystemTime(new Date("2026-12-09T16:00:00Z"));
      t.directory([...STAFF, TAMSEN]);
      onFile(t);
      t.as("salon_director", KEARNEY, MANAGER);
      const output = readFollowUps(t);
      await t.thread().say(FOLLOW_UPS);
      expect(output()?.counts, JSON.stringify(output()).slice(0, 600)).toMatchObject({ overdue: 8 });
    },
  },
  {
    id: "dec9-hr-coaching-out-of-view-history-kept",
    title: `HR asks "${HISTORY}" with the flag on: find_past_forms still returns the Salon Director's coaching forms (progressive discipline needs them)`,
    report: REPORT,
    status: "fixed",
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || !hrApprovalEnabled()) return;
      vi.setSystemTime(new Date("2026-12-09T16:00:00Z"));
      t.directory([...STAFF, TAMSEN]);
      onFile(t);
      asHr(t);
      const model = loopStandIn((view: LoopView) =>
        lastResult(view, "find_past_forms")
          ? { text: "Here is what is on file." }
          : { tool: "find_past_forms", input: { employee_name: NAME, forms_on_file_evidence: evidenceFrom(view, NAME) } },
      );
      t.loopModel!(model);
      await t.thread().say(HISTORY);
      const output = (model.views.flatMap((view) => view.results.filter((result) => result.tool === "find_past_forms")).at(-1)?.output ?? {}) as Record<string, unknown>;
      const forms = JSON.stringify(output.forms ?? []);
      // The Salon Director's three Coaching Forms reach the model for HR, as they did before the flag.
      for (const id of ["coaching-1", "coaching-2", "coaching-3"]) expect(forms, JSON.stringify(output).slice(0, 800)).toContain(`"instance_id":"${id}"`);
    },
  },
];
