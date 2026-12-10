import { isOfferLetterTemplate } from "./offer-letter-library";

/**
 * ============================================================================
 * THE MANAGER PUTS IN THE FOLLOW-UP DATE (HR meeting, 9 Dec 2026; FOLLOW_UP_DATE_REQUIRED_ENABLED)
 * ============================================================================
 *
 * HR (Colene): "the manager submitting either the corrective action or the exit form they should always be the one to
 * put in the follow-up date. So it puts it on them to look at the schedule and assume that the follow-up date will be
 * that employee's next scheduled shift." … "we need a prompt telling the manager that they have to put in the
 * follow-up date." … "There may be some situations where they want me to approve it that day so they can actually
 * administer it on that date."
 *
 * Pau: "for the follow-up date for the normal CA, I have it set up wherein the AI fills in … a week after it was
 * created. So do we agree that we just remove all that and just make it required for the managers to just manually put
 * in the date?" HR: "Yeah, I think the managers need to look at the schedule, select that employee's next shift, and,
 * and use that as the follow-up date." Offer letters: Marissa, "I would say 3 days."
 *
 * With the flag on:
 *   - the agent loop sets no automatic follow-up date on any form (`follow-up-default.ts`); a date the manager stated
 *     in their own words still wins;
 *   - a Corrective Action, exit form or offer letter card with no date asks for one (`followUpAskLine`);
 *   - Finalize and "Finalize and send for approval" refuse those forms with no follow-up date
 *     (`instances.ts` finalizePreflight), the way a blank required field is refused;
 *   - the form's follow-up date control says it is required, with the same guidance (`followUpRequiredHint`).
 * A same-day date is fine. Coaching forms are not affected (HR does not track them).
 *
 * Pure and browser-safe: the flag is read by the callers.
 */

/** Which kind of form must carry a follow-up date: the guidance differs for an offer letter. */
export type FollowUpRequiredKind = "corrective" | "exit" | "offer";

/** The key a refusal names, so the form outlines the follow-up date control. Not a field of the form's body. */
export const FOLLOW_UP_DATE_KEY = "follow_up_date";
export const FOLLOW_UP_DATE_LABEL = "Follow-up date";

/** Ask Sunny's Corrective Action forms: the Corrective Action Form and the MSB CA. */
const CORRECTIVE_ACTION_KEYS: ReadonlySet<string> = new Set(["dpoa", "msb-ca"]);
/** Ask Sunny's Resignation/Exit Form. */
const EXIT_KEYS: ReadonlySet<string> = new Set(["stc-exit"]);

export function followUpRequiredKind(form: { templateKey: string; layoutFamily?: string | null }): FollowUpRequiredKind | null {
  if (CORRECTIVE_ACTION_KEYS.has(form.templateKey)) return "corrective";
  if (EXIT_KEYS.has(form.templateKey) || form.layoutFamily === "exit") return "exit";
  if (isOfferLetterTemplate(form.templateKey) || form.layoutFamily === "offer") return "offer";
  return null;
}

function firstNameOf(name: string | null | undefined): string | null {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  return first ? first : null;
}

function shiftOf(name: string | null | undefined): string {
  const first = firstNameOf(name);
  return first ? `${first}'s next scheduled shift` : "the employee's next scheduled shift";
}

/** The card's line, when it has no follow-up date: "Follow-up date: not set — enter Avery's next scheduled shift." */
export function followUpAskLine(kind: FollowUpRequiredKind, employeeName: string | null | undefined): string {
  return kind === "offer"
    ? "Follow-up date: not set — enter one, usually within 3 days."
    : `Follow-up date: not set — enter ${shiftOf(employeeName)}.`;
}

/** The hint under the form's follow-up date control. */
export function followUpRequiredHint(kind: FollowUpRequiredKind, employeeName: string | null | undefined): string {
  return kind === "offer"
    ? "Required: enter a follow-up date, usually within 3 days."
    : `Required: check the schedule and enter ${shiftOf(employeeName)}. Today is fine if it needs approving today.`;
}

/** Finalize's refusal, in plain words. */
export function followUpRequiredMessage(kind: FollowUpRequiredKind, employeeName: string | null | undefined): string {
  return kind === "offer"
    ? "A follow-up date is required before this offer letter is finalized or sent for approval: enter one, usually within 3 days."
    : `A follow-up date is required before this form is finalized or sent for approval: check the schedule and enter ${shiftOf(employeeName)} (today is fine if it needs approving today).`;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The follow-up date this form still needs at Finalize, or null: only a Corrective Action, exit form or offer letter,
 * and only when the date Finalize would save is empty. `followUpDate` is the date sent with Finalize (the form's
 * control), which is the one the finalized form keeps.
 */
export function missingFollowUpDate(
  form: { templateKey: string; layoutFamily?: string | null; employeeName?: string | null },
  followUpDate: string | null | undefined,
): { field: { key: string; label: string }; message: string } | null {
  const kind = followUpRequiredKind(form);
  if (!kind) return null;
  if (typeof followUpDate === "string" && ISO_DATE.test(followUpDate.trim())) return null;
  return {
    field: { key: FOLLOW_UP_DATE_KEY, label: FOLLOW_UP_DATE_LABEL },
    message: followUpRequiredMessage(kind, form.employeeName),
  };
}
