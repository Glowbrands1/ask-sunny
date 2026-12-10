import { envFlag } from "@/lib/config/chat-quality-flags";
import { canAccessAdminConsole } from "@/lib/permissions";
import type { Role } from "@/types";

/**
 * ============================================================================
 * COACHING FORMS ARE OUT OF HR'S LISTS (HR and Pau, meeting 9 Dec 2026)
 * ============================================================================
 *
 * HR: "The other thing, coaching forms, when the managers go in and ask Sunny and Bubbles to create a coaching Can those
 * be like removed from my view since I don't have to track them and they don't need my approval?" Pau: "Yes,
 * definitely. … I'll remove any notifications regarding coaching forms."
 *
 * A coaching form never waits for HR (`HR_EXEMPT_PERMISSIONS`), yet an HR approver reads every salon, so Form
 * Monitoring's list, its Open and Overdue pills and banner, the Overview's follow-up card, the rail badge and the
 * calendar were full of managers' coachings HR does not track. With FORMS_HR_COACHING_HIDDEN_ENABLED on, for an HR
 * approver who is not an administrator (`ADMIN_CONSOLE_ROLES`), a coaching form somebody else made is left out of all
 * of them (`coachingOutOfHrView`; the list is narrowed in the query too, `coachingListFilterFor`).
 *
 * WHAT STAYS:
 *   - a coaching HR made, or whose follow-up was handed to HR (`follow_up_owner`): it is HR's own work;
 *   - HR's search by employee on Form Monitoring, opening a form by its link, and what the AI reads about a person's
 *     forms (find_past_forms, the FORMS ON FILE block): HR still needs coaching history for progressive discipline.
 *     Only the noise of lists, counts and reminders goes;
 *   - everything for administrators, and for every other reader.
 *
 * The AI's read_follow_ups reads the same queue the pages count (`followUpQueueOf`), so its counts match the page.
 * Off, nothing changes.
 */
export const HR_COACHING_HIDDEN_FLAG = "FORMS_HR_COACHING_HIDDEN_ENABLED";

export function hrCoachingHiddenEnabled(): boolean {
  return envFlag("FORMS_HR_COACHING_HIDDEN_ENABLED");
}

/**
 * The permission that makes a template a coaching form, by the template's own permission and never its layout (the
 * Demotion and Position Transfer forms share the coaching layout). Held by exactly the Coaching Form and the Follow-Up
 * Coaching Form; it is also the one permission HR approval exempts (`HR_EXEMPT_PERMISSIONS`, checked in the test).
 */
export const COACHING_PERMISSION = "create_coaching_form";

/** The two coaching templates, by key: only for a row that does not carry its template's permission. */
export const COACHING_TEMPLATE_KEYS: ReadonlySet<string> = new Set(["coaching", "follow-up-coaching"]);

export interface CoachingFacts {
  readonly templateKey?: string | null;
  /** The template's `required_permission`, as `form_instance_overview` carries it. */
  readonly requiredPermission?: string | null;
}

/** Whether this form is a Coaching Form or a Follow-Up Coaching Form. */
export function isCoachingForm(instance: CoachingFacts): boolean {
  if (typeof instance.requiredPermission === "string" && instance.requiredPermission.length > 0) {
    return instance.requiredPermission === COACHING_PERMISSION;
  }
  return COACHING_TEMPLATE_KEYS.has(instance.templateKey ?? "");
}

export interface CoachingReader {
  readonly id: string;
  readonly role: Role | null;
  /** This reader approves forms as HR (`form_hr_approvers`). */
  readonly hrApprover?: boolean;
}

/** Whether this reader is one whose lists leave other people's coaching forms out: an HR approver, not an administrator. */
export function hidesOthersCoaching(reader: CoachingReader): boolean {
  if (!hrCoachingHiddenEnabled()) return false;
  if (reader.hrApprover !== true) return false;
  return !(reader.role !== null && canAccessAdminConsole(reader.role));
}

/**
 * Whether this form is left out of this reader's lists, counts and reminders: a coaching form, for an HR approver who
 * is not an administrator, that they neither created nor own the follow-up of.
 */
export function coachingOutOfHrView(
  reader: CoachingReader,
  instance: CoachingFacts & { readonly createdBy: string; readonly followUpOwner?: string | null },
): boolean {
  if (!hidesOthersCoaching(reader)) return false;
  if (!isCoachingForm(instance)) return false;
  if (instance.createdBy === reader.id) return false;
  return !(instance.followUpOwner && instance.followUpOwner === reader.id);
}

/**
 * The same rule as a list filter (`InstanceListFilter.hideCoachingExceptFor`), so the list's limit applies to what HR
 * is shown. Empty for every reader the rule does not apply to.
 */
export function coachingListFilterFor(reader: CoachingReader): { hideCoachingExceptFor?: string } {
  return hidesOthersCoaching(reader) ? { hideCoachingExceptFor: reader.id } : {};
}
