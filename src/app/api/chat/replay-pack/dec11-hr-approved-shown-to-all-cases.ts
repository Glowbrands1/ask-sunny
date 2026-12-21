import { expect, vi } from "vitest";

import { hrApprovalEnabled } from "@/lib/forms/hr-approval-rules";

import { KEARNEY, STAFF, type DirectoryRow, type ReplayCase, type ReplayContext } from "./cases";
import { evidenceFrom, lastResult, loopStandIn, type LoopView } from "./loop-stand-in";

/**
 * ============================================================================
 * "APPROVED" FOR EVERYONE WHO CAN SEE THE FORM (HR meeting 9–11 Dec 2026; CLAUDE.md §2 and §5)
 * ============================================================================
 *
 * The request: "Make approved CAs clearly labeled 'Approved' for everyone, not just the creator" — a manager reported
 * that a colleague at the salon could not see that a Corrective Action had been approved. "Approved by HR" went only to
 * the form's creator, its senders and HR (`mayReadHrDecision`). With FORMS_HR_APPROVED_SHOWN_TO_ALL_ENABLED on, every
 * reader who can see the form is told it was approved (Form Monitoring, and the AI's find_past_forms as
 * `approved_by_hr`); a form still waiting for HR stays private. Every person is invented.
 */
const REPORT = `HR meeting, Dec 2026: "Make approved CAs clearly labeled 'Approved' for everyone, not just the creator" (a colleague couldn't see it); invented people`;
const FLAG = "FORMS_HR_APPROVED_SHOWN_TO_ALL_ENABLED";
const CREATOR = "sd-ilsabet-varro";
const NAME = "Corwen Aldous";
const CORWEN: DirectoryRow = { id: "e-corwen-aldous", firstName: "Corwen", lastName: "Aldous", preferredFirstName: null, employmentStatus: "active", salonIds: ["loc-0309"], positionName: "Tanning Consultant" };
const ASKED = `did ${NAME} have any corrective actions?`;

function onFile(t: ReplayContext): void {
  (t.forms() as Record<string, unknown>[]).push({
    id: "ca-approved", ...t.templateIds!("dpoa"), variant_key: null, employee_name: NAME, employee_role: null, location_id: KEARNEY.primaryAreaId,
    location_name: "NE Kearney", created_by: CREATOR, created_by_role: "salon_director", source: "ask_sunny", status: "finalized",
    form_date: "2026-12-08", follow_up_date: "2026-12-15", followed_up_at: null, followed_up_by: null, finalized_at: "2026-12-09T15:00:00Z",
    archived_at: null, revises_instance_id: null, hr_approval_state: "approved", hr_approval_requested_by: CREATOR,
    hr_approval_requested_at: "2026-12-08T15:00:00Z", hr_approval_senders: [CREATOR], follow_up_owner: null,
    created_at: "2026-12-08T15:00:00Z", updated_at: "2026-12-09T15:00:00Z",
  });
}

/** Another manager at the same salon (the replay's own sign-in, not the creator) asks about the person's CAs. */
async function colleagueAsks(t: ReplayContext): Promise<Record<string, unknown>> {
  vi.setSystemTime(new Date("2026-12-11T16:00:00Z"));
  t.directory([...STAFF, CORWEN]);
  onFile(t);
  t.as("salon_director", KEARNEY);
  const model = loopStandIn((view: LoopView) =>
    lastResult(view, "find_past_forms")
      ? { text: "Here is what is on file." }
      : { tool: "find_past_forms", input: { employee_name: NAME, forms_on_file_evidence: evidenceFrom(view, NAME) } },
  );
  t.loopModel!(model);
  await t.thread().say(ASKED);
  return (model.views.flatMap((view) => view.results.filter((result) => result.tool === "find_past_forms")).at(-1)?.output ?? {}) as Record<string, unknown>;
}

export const DEC11_HR_APPROVED_SHOWN_TO_ALL_CASES: ReplayCase[] = [
  {
    id: "dec11-hr-approved-shown-to-all-colleague-asks",
    title: `a colleague (not the creator) asks "${ASKED}": find_past_forms tells the model the CA was approved by HR, as Form Monitoring shows it`,
    report: REPORT,
    status: { open: `${FLAG} is off in production: only the creator, its senders and HR are told the CA was approved` },
    fixFlags: [FLAG],
    async run(t) {
      if (!t.loopOn?.() || !hrApprovalEnabled()) throw new Error("needs AGENT_LOOP_ENABLED and FORMS_HR_APPROVAL_ENABLED (both on in production)");
      const output = await colleagueAsks(t);
      const forms = (output.forms ?? []) as Record<string, unknown>[];
      expect(forms.length, JSON.stringify(output).slice(0, 600)).toBe(1);
      expect(forms[0], "the approval did not reach the model").toMatchObject({ approved_by_hr: true });
      expect(JSON.stringify(output), "who sent it to HR reached a reader who may not see it").not.toContain(CREATOR);
    },
  },
];
