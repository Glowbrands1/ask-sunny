import "server-only";

import { notifyOps } from "@/lib/ops/alerts";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import type { FormsActor } from "./access";
import { caLevelCheckEnabled, caLevelCheckFor, type CaLevelCheck } from "./ca-level-check";
import {
  HR_COMMENT_KIND,
  HR_DECISION_KIND,
  HR_PENDING_TAB_HREF,
  HR_REQUEST_KIND,
  HR_SENT_KIND,
  HR_UPDATED_KIND,
  clearRequestBells,
  formHref,
  ringBells,
  withoutUnread,
} from "./hr-approval-bells";
import { accountEmail, listHrApprovers, readHrApprovers, resolveHrApprover } from "./hr-approval-approvers";
import {
  CORRECTIVE_ACTION_KEY,
  HR_STATE_LABEL,
  districtManagerReadsWithHr,
  approvableFromSentBack,
  awaitingHr,
  heldForHr,
  isCreatorOrSender,
  hrApprovalEnabled,
  isOverdue,
  mayReadHrDecision,
  templateRoutesToHr,
  waitingLabel,
  type HrApprovalState,
  type HrDecision,
} from "./hr-approval-rules";
import type { CaDraftRow } from "./ca-draft-review";
import { actorMaySeeInstance } from "./instance-scope";
import { authorizedSalonIds } from "./location-scope";
import { hiddenAsPrivate } from "./private-creators";
import { mayUseHrTrackingSheet } from "./hr-tracking-viewers";
import {
  fillNoPriorActionsFound,
  finalizeInstance,
  finalizePreflight,
  loadInstance,
  type FinalizeOptions,
  type InstanceRow,
} from "./instances";

/**
 * ============================================================================
 * HR APPROVAL — WHAT HAPPENS, IN ORDER
 * ============================================================================
 *
 * The rules (who sees what, which forms, Central-time business days) are in
 * `hr-approval-rules.ts`. This file does the writes:
 *
 *   send      the manager's "Finalize and send for approval": Finalize's own
 *             checks run first (required fields, unverified policy), then the
 *             form is marked pending and HR's bell rings. Still a draft.
 *   decide    HR approves (the form is finalized as Finalize always did, and
 *             marked approved in the same write), rejects, or sends it back,
 *             with a note required for anything but approve. The creator's
 *             bell rings.
 *   comment   HR or the creator adds a note; the other's bell rings.
 *   edit      while it waits, HR, its creator or a sender may change it (owner, 24 Nov 2026: "make sure the edited
 *             form carries over to [HR] so she sees the updated version"). It is the same form, so HR's queue and
 *             approval page read the updated values; a manager's change rings HR's bell once until read.
 *   view      the approval state and every note, for the creator and HR only.
 *
 * Every note is in `form_hr_approval_events`, which nothing serves to anybody
 * but the form's creator and HR (`mayReadHrDecision`).
 */

export class HrApprovalError extends Error {
  readonly status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.name = "HrApprovalError";
    this.status = status;
  }
}

/** What the card shows when Finalize could not check whether the form goes to HR (`HrApprovalUncheckedError`). */
export const HR_APPROVAL_UNCHECKED_MESSAGE = "I couldn't check HR approval just now, so the form wasn't finalized. Please try again in a moment.";
export const HR_APPROVAL_UNCHECKED = "hr_approval_unchecked";

/**
 * FINALIZE COULD NOT CHECK HR APPROVAL (audit, 28 Nov 2026): the approver list could not be read, so whether this form
 * must go to HR is unknown. It is not finalized, and stays a draft; 503, so the card says to try again.
 */
export class HrApprovalUncheckedError extends HrApprovalError {
  readonly code = HR_APPROVAL_UNCHECKED;
  constructor() {
    super(HR_APPROVAL_UNCHECKED_MESSAGE, 503);
    this.name = "HrApprovalUncheckedError";
  }
}

const NOTE_LIMIT = 4000;

function cleanNote(note: unknown): string | null {
  if (typeof note !== "string") return null;
  const trimmed = note.trim();
  return trimmed.length > 0 ? trimmed.slice(0, NOTE_LIMIT) : null;
}

/**
 * A bell's body when it carries a note: THE NOTE FIRST, then the form. The bell shows a few lines of the body, so a
 * note written after the form line was cut off before anyone could read it (owner, 23 Nov 2026: "make it appear in
 * notification").
 */
export function noteThenForm(note: string, line: string): string {
  return `\u201c${note}\u201d \u2014 ${line}`;
}

/** "Corrective Action Form for Jane D. at Wornall" — the line every bell and list uses. */
export function formLine(instance: Pick<InstanceRow, "templateName" | "employeeName" | "locationName">): string {
  const where = instance.locationName ? ` at ${instance.locationName}` : "";
  return `${instance.templateName || "Form"} for ${instance.employeeName}${where}`;
}

/**
 * HR'S FINALIZE IS HR'S APPROVE (port from Ask Bubbles; HR there, 11 Dec 2026: "I finalized a CA for <P> and it will
 * not let me approve"). HR sent a manager's Corrective Action back, made the changes on the form herself and pressed
 * Finalize, not Approve. Finalize finalized it past HR approval and cleared its state: no Approve button, nothing
 * recorded, the manager never told. Now HR's Finalize on someone else's form that is waiting for HR or sent back by HR IS
 * the Approve (`decideHrApproval`): recorded as approved, the manager told (owner, 11 Dec 2026). Not on a form HR
 * created or sent: that is HR's own form.
 */
export function finalizeIsHrApproval(actor: FormsActor, instance: InstanceRow): boolean {
  if (!hrApprovalEnabled() || !actor.verified || actor.hrApprover !== true) return false;
  if (instance.status !== "draft") return false;
  if (instance.hrApprovalState !== "pending" && instance.hrApprovalState !== "changes_requested") return false;
  return !isCreatorOrSender(actor, instance);
}

/**
 * Whether this actor's Finalize sends the form to HR instead. Off with the flag, and while no active approver exists;
 * never for the two coaching forms; never for a preview identity, which no HR account could answer; never when it is
 * HR's Approve (`finalizeIsHrApproval`).
 *
 * AN HR APPROVER'S OWN FORMS WAIT FOR APPROVAL TOO (owner, 11 Dec 2026, for both apps: "let remove skipping her
 * approval when she creates it"). They used to finalize at once (owner, Nov 2026: "her own forms skip this step"),
 * all but an offer letter; now every one is sent like anyone's, and HR approves it on the card.
 */
export async function finalizeGoesToHr(actor: FormsActor, instance: InstanceRow): Promise<boolean> {
  if (!hrApprovalEnabled() || !actor.verified) return false;
  if (instance.status !== "draft") return false;
  if (finalizeIsHrApproval(actor, instance)) return false;
  /*
   * NO APPROVER, NO HOLD. With the flag on and nobody on `form_hr_approvers`, a form sent to HR would wait with nobody
   * able to approve it — so Finalize finalizes as before until an approver exists.
   *
   * AN UNREADABLE LIST IS NOT "NOBODY" (audit, 28 Nov 2026): a failed read used to read as no approvers, so a database
   * blip finalized a Corrective Action without HR. Now Finalize is refused, the form stays a draft, and the manager is
   * told to try again (`HrApprovalUncheckedError`).
   */
  const approvers = await readHrApprovers();
  if (!approvers.ok) throw new HrApprovalUncheckedError();
  if (approvers.approvers.length === 0) return false;
  // By the template's id, which every form row carries: the template's own permission decides (`templateRoutesToHr`).
  const { data, error } = await getSupabaseAdmin()
    .from("form_templates")
    .select("required_permission")
    .eq("id", instance.templateId)
    .maybeSingle();
  if (error) throw new Error(`Could not read the form's template: ${error.message}`);
  const permission = (data as { required_permission?: unknown } | null)?.required_permission;
  return templateRoutesToHr(typeof permission === "string" ? permission : null);
}

async function recordHrEvent(instanceId: string, action: string, actor: string, note: string | null): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("form_hr_approval_events")
    .insert({ instance_id: instanceId, action, actor, note });
  if (error) throw new Error(`Could not record the HR approval step: ${error.message}`);
}

/** The approval history's facts (no notes): what `approvableFromSentBack` reads. */
async function approvalEventFacts(instanceId: string): Promise<{ action: string; actor: string; at: string }[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("form_hr_approval_events")
    .select("action, actor, created_at")
    .eq("instance_id", instanceId)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) throw new Error(`Could not read the approval history: ${error.message}`);
  return ((data ?? []) as { action: string; actor: string; created_at: string }[]).map((row) => ({ action: row.action, actor: row.actor, at: row.created_at }));
}

async function displayName(appUserId: string): Promise<string> {
  try {
    const { data } = await getSupabaseAdmin().from("app_users").select("display_name").eq("id", appUserId).maybeSingle();
    const name = (data as { display_name?: unknown } | null)?.display_name;
    return typeof name === "string" && name.trim().length > 0 ? name.trim() : "A manager";
  } catch {
    return "A manager";
  }
}

/** The manager's "Finalize and send for approval". Throws Finalize's own errors while the form can still be fixed. */
export async function sendForHrApproval(
  instanceId: string,
  actor: FormsActor,
  followUpDate: string | null,
  options: FinalizeOptions = {},
  /** The sender's optional "Note to HR", typed beside the button: kept in the approval history and put in HR's bell. */
  noteInput: unknown = null,
): Promise<InstanceRow> {
  const before = await loadInstance(instanceId);
  if (!before) throw new HrApprovalError("That form no longer exists.", 404);
  if (before.instance.status !== "draft") throw new HrApprovalError("This form is already finalized.");
  const senderNote = cleanNote(noteInput);
  if (heldForHr(before.instance.hrApprovalState)) throw new HrApprovalError("This form is already waiting for HR approval.");
  // Anyone the route let edit this draft may send it (owner, 23 Nov 2026); they are recorded as its sender.

  // ALL_FIELDS_REQUIRED_ENABLED: a blank Corrective Action history box is written "N/A" before the checks.
  // FOLLOW_UP_DATE_REQUIRED_ENABLED: the follow-up date sent with the form is checked as Finalize checks it.
  finalizePreflight(await fillNoPriorActionsFound(before, actor.id), { ...options, followUpDate });

  const now = new Date().toISOString();
  const { data, error } = await getSupabaseAdmin()
    .from("form_instances")
    .update({
      hr_approval_state: "pending",
      hr_approval_requested_at: now,
      hr_approval_follow_up_date: followUpDate,
      hr_approval_requested_by: actor.id,
      hr_approval_senders: [...new Set([...before.instance.hrApprovalSenders, actor.id])],
      hr_approval_decided_at: null,
      hr_approval_decided_by: null,
    })
    .eq("id", instanceId)
    .eq("status", "draft")
    .or("hr_approval_state.is.null,hr_approval_state.eq.changes_requested,hr_approval_state.eq.rejected")
    .select("id")
    .maybeSingle();
  if (error) throw new Error(`Could not send the form for approval: ${error.message}`);
  if (!data) throw new HrApprovalError("This form changed while you were sending it. Reload it and try again.");

  await recordHrEvent(
    instanceId,
    "submitted",
    actor.id,
    options.acknowledgeUnverifiedPolicy === true ? "Sent with an unverified policy reference, acknowledged by the manager." : null,
  );
  // The sender's note is its own entry, so the history reads "sent it for approval", then "added a note" with the text.
  if (senderNote) await recordHrEvent(instanceId, "commented", actor.id, senderNote);

  const [approversRead, creator] = await Promise.all([readHrApprovers(), displayName(actor.id)]);
  const approvers = approversRead.ok ? approversRead.approvers : [];
  /*
   * Audit, 29 Nov 2026: the manager is told "Sent for HR approval" whatever happens here. When HR could not be read, or
   * no active approver exists, nobody can approve this form: the owner is told, codes only. An approver sending their
   * own form (owner, 11 Dec 2026) is not that: they approve it themselves on the card, even as the only approver.
   */
  if (!approversRead.ok || approvers.length === 0) {
    await notifyOps({
      kind: "hr_approval_request_not_rung",
      title: "HR approval: a form was sent but no approver was told",
      detail: !approversRead.ok ? "A form was sent for HR approval, but the approvers could not be read, so no bell rang (approvers_read_failed)." : "A form was sent for HR approval, but there is no other active HR approver to ring (no_approver).",
      href: HR_PENDING_TAB_HREF,
    });
  }
  await ringBells(
    approvers
      .filter((approver) => approver.id !== actor.id)
      .map((approver) => ({
        recipientEmail: approver.email,
        kind: HR_REQUEST_KIND,
        title: "A form is waiting for your approval",
        body: senderNote
          ? noteThenForm(senderNote, `${formLine(before.instance)}, sent by ${creator}.`)
          : `${formLine(before.instance)}, sent by ${creator}.`,
        href: formHref(instanceId),
      })),
  );

  const after = await loadInstance(instanceId);
  /*
   * THE SENDER'S RECEIPT (owner, 24 Nov 2026: "they should get a notification as well that they have sent it for
   * approval"): the sender and the person who started it, so both know HR has it and that it is not final yet.
   */
  await ringBells(
    (await creatorAndSenderEmails((after ?? before).instance)).map((recipientEmail) => ({
      recipientEmail,
      kind: HR_SENT_KIND,
      title: "You sent a form for HR approval",
      body: `${formLine(before.instance)}. HR reviews it and it is final once HR approves it. You can still edit it; HR sees your changes.`,
      href: formHref(instanceId),
    })),
  );
  return (after ?? before).instance;
}

/** HR's Approve, Reject or Send back. A note is required for anything but Approve. */
export async function decideHrApproval(
  instanceId: string,
  actor: FormsActor,
  decision: HrDecision,
  noteInput: unknown,
  /** HR's Finalize as Approve (`finalizeIsHrApproval`): the follow-up date on HR's card, kept over the one sent with it. */
  options: { followUpDate?: string | null } = {},
): Promise<InstanceRow> {
  if (actor.hrApprover !== true) throw new HrApprovalError("Only HR can decide on this form.", 403);
  const before = await loadInstance(instanceId);
  if (!before) throw new HrApprovalError("That form no longer exists.", 404);
  /*
   * A form HR sent back may be APPROVED, or SENT BACK AGAIN with a note (QA: HR may still need more changes). First only
   * once the manager replied (Pau, via QA, 23 Nov 2026); then always (owner, 24 Nov 2026: "check if HR approver has tha
   * button to actually approve the form after goin gback and forth with manager ... can u keep the button "approve"
   * there always"). Reject still needs it waiting.
   */
  const fromSentBack =
    decision !== "reject" &&
    before.instance.status === "draft" &&
    before.instance.hrApprovalState === "changes_requested";
  if (!heldForHr(before.instance.hrApprovalState) && !fromSentBack) {
    throw new HrApprovalError("This form is not waiting for HR approval.");
  }
  const note = cleanNote(noteInput);
  if (decision !== "approve" && !note) {
    throw new HrApprovalError(
      decision === "reject" ? "Add a note saying why the form is rejected." : "Add a note saying what needs to change.",
      400,
    );
  }

  const supabase = getSupabaseAdmin();
  let instance: InstanceRow;
  if (decision === "approve") {
    // Read the follow-up date the manager chose when they sent it.
    const { data } = await supabase.from("form_instances").select("hr_approval_follow_up_date").eq("id", instanceId).maybeSingle();
    const sentWith = (data as { hr_approval_follow_up_date?: unknown } | null)?.hr_approval_follow_up_date;
    const followUp = typeof options.followUpDate === "string" && options.followUpDate.trim() ? options.followUpDate : sentWith;
    /*
     * THE FORM'S OWN HISTORY SAYS THE MANAGER FINALIZED IT — they pressed "Finalize and send for approval", and it
     * takes effect now. HR's approval is recorded only in the approval history, which only the creator and HR read
     * (owner: "im the only one to see [HR's] note or approval"); the general history is served to every reader of
     * the finalized form, so naming HR there would tell them.
     */
    instance = await finalizeInstance(instanceId, before.instance.createdBy, typeof followUp === "string" ? followUp : null, {
      // HR approving is the acknowledgement: they have read the form, edited it if they chose to, and approved it.
      acknowledgeUnverifiedPolicy: true,
      fromHrApproval: true,
      hrDecidedBy: actor.id,
    });
  } else {
    const state: HrApprovalState = decision === "reject" ? "rejected" : "changes_requested";
    const { data, error } = await supabase
      .from("form_instances")
      .update({ hr_approval_state: state, hr_approval_decided_at: new Date().toISOString(), hr_approval_decided_by: actor.id })
      .eq("id", instanceId)
      // Waiting for HR, or (send back again) sent back and replied to, as it was read above.
      .eq("hr_approval_state", fromSentBack ? "changes_requested" : "pending")
      .select("id")
      .maybeSingle();
    if (error) throw new Error(`Could not record the decision: ${error.message}`);
    if (!data) throw new HrApprovalError("This form changed while you were deciding. Reload it and try again.");
    const reloaded = await loadInstance(instanceId);
    instance = (reloaded ?? before).instance;
  }

  const action = decision === "approve" ? "approved" : decision === "reject" ? "rejected" : "changes_requested";
  await recordHrEvent(instanceId, action, actor.id, note);
  await clearRequestBells(instanceId);

  // The creator and the sender, once each when they are the same person; never HR about HR's own decision (their own form).
  const deciderEmail = await accountEmail(actor.id);
  const decisionRecipients = (await creatorAndSenderEmails(before.instance)).filter((email) => email !== deciderEmail);
  if (decisionRecipients.length > 0) {
    const title =
      decision === "approve"
        ? "HR approved your form"
        : decision === "reject"
          ? "HR rejected your form"
          : "HR sent your form back for changes";
    await ringBells(
      decisionRecipients.map((recipientEmail) => ({
        recipientEmail,
        kind: HR_DECISION_KIND,
        title,
        body: note ? noteThenForm(note, `${formLine(before.instance)}.`) : `${formLine(before.instance)}.`,
        href: formHref(instanceId),
      })),
    );
  }
  return instance;
}

/** The emails of the form's creator and everyone who has sent it, without duplicates. */
async function creatorAndSenderEmails(
  instance: Pick<InstanceRow, "createdBy" | "hrApprovalRequestedBy" | "hrApprovalSenders">,
): Promise<string[]> {
  const ids = [
    ...new Set([instance.createdBy, instance.hrApprovalRequestedBy, ...instance.hrApprovalSenders].filter((id): id is string => Boolean(id))),
  ];
  const emails = await Promise.all(ids.map((id) => accountEmail(id)));
  return [...new Set(emails.filter((email): email is string => Boolean(email)))];
}

/** A note from HR, or from the form's creator or sender. HR's note rings the creator and the sender; theirs rings HR. */
export async function commentOnHrApproval(instanceId: string, actor: FormsActor, noteInput: unknown): Promise<void> {
  const loaded = await loadInstance(instanceId);
  if (!loaded) throw new HrApprovalError("That form no longer exists.", 404);
  if (!mayReadHrDecision(actor, loaded.instance)) throw new HrApprovalError("That form no longer exists.", 404);
  const note = cleanNote(noteInput);
  if (!note) throw new HrApprovalError("Write a note first.", 400);

  await recordHrEvent(instanceId, "commented", actor.id, note);

  const fromHr = actor.hrApprover === true && !isCreatorOrSender(actor, loaded.instance);
  const [recipients, author] = await Promise.all([
    fromHr
      ? creatorAndSenderEmails(loaded.instance)
      : listHrApprovers().then((approvers) => approvers.filter((approver) => approver.id !== actor.id).map((approver) => approver.email)),
    fromHr ? Promise.resolve("HR") : displayName(actor.id),
  ]);
  await ringBells(
    recipients.map((recipientEmail) => ({
      recipientEmail,
      kind: HR_COMMENT_KIND,
      title: fromHr ? "HR added a note to your form" : `${author} added a note on a form you are approving`,
      body: noteThenForm(note, formLine(loaded.instance)),
      href: formHref(instanceId),
    })),
  );
}

/**
 * Who may change a form while it waits for HR: HR, its creator and anyone who sent it (owner, 24 Nov 2026); and a
 * Corrective Action's District Managers ("viewing them prior to HR if any edits need done", 1 Jan 2027), at the
 * salons they cover: checked here, because the chat asks this before the form's own guard.
 */
export function mayEditWhileWithHr(actor: FormsActor, instance: InstanceRow): boolean {
  if (!heldForHr(instance.hrApprovalState)) return false;
  if (actor.hrApprover === true || (actor.verified && isCreatorOrSender(actor, instance))) return true;
  return districtManagerReadsWithHr(actor, instance) && actorMaySeeInstance(actor, instance);
}

/** Saves by the same person this close together are one edit in the approval history: the card saves as they type. */
const EDIT_COALESCE_MS = 15 * 60 * 1000;

/**
 * A waiting form's values were changed by HR, its creator or a sender: recorded in the approval history (once per
 * sitting), and, when it was the manager, HR's bell says the form was updated, so HR reviews the new version.
 */
export async function recordHrEdit(instanceId: string, actor: FormsActor, now: Date = new Date()): Promise<void> {
  const facts = await approvalEventFacts(instanceId);
  const last = facts[facts.length - 1];
  const recent = last && last.action === "edited" && last.actor === actor.id && now.getTime() - new Date(last.at).getTime() < EDIT_COALESCE_MS;
  if (!recent) await recordHrEvent(instanceId, "edited", actor.id, null);

  if (actor.hrApprover === true) return;
  const loaded = await loadInstance(instanceId);
  if (!loaded) return;
  const href = formHref(instanceId);
  const approvers = (await listHrApprovers()).filter((approver) => approver.id !== actor.id).map((approver) => approver.email);
  const editor = await displayName(actor.id);
  // A sent-back form the manager edited is their reply: HR may approve it now (`approvableFromSentBack`).
  const sentBack = loaded.instance.hrApprovalState === "changes_requested";
  await ringBells(
    (await withoutUnread(HR_UPDATED_KIND, href, approvers)).map((recipientEmail) => ({
      recipientEmail,
      kind: HR_UPDATED_KIND,
      title: sentBack ? "A form you sent back was updated" : "A form waiting for your approval was updated",
      body: sentBack
        ? `${formLine(loaded.instance)}, changed by ${editor}. You can approve it now, or send it back again.`
        : `${formLine(loaded.instance)}, changed by ${editor}. Open it to see the updated version.`,
      href,
    })),
  );
}

/**
 * A save to a form HR sent back, by its creator or a sender, from any path (the card, or chat): recorded in the
 * approval history as the manager's reply, and HR is told (owner, 24 Nov 2026: editing alone counts as a reply).
 * Anybody else's save, or a form in any other state, records nothing here.
 */
export async function recordSentBackEdit(instance: InstanceRow, actorId: string): Promise<void> {
  if (instance.status !== "draft" || instance.hrApprovalState !== "changes_requested") return;
  // A District Manager's edit of a Corrective Action HR sent back reaches HR too; it is not the manager's reply.
  if (!isCreatorOrSender({ id: actorId }, instance) && !(instance.templateKey === CORRECTIVE_ACTION_KEY && (await isDistrictManager(actorId)))) return;
  // HR's own edit of a form they sent back is recorded by the route, and is never the manager's reply.
  if (await resolveHrApprover(actorId)) return;
  await recordHrEdit(instance.id, { id: actorId, role: null, verified: true, scope: null, visibility: null, hrApprover: false } as unknown as FormsActor);
}

/** Whether this account is an active District Manager; a failed read is no. The save itself was authorized by its route. */
async function isDistrictManager(accountId: string): Promise<boolean> {
  try {
    const { data } = await getSupabaseAdmin().from("app_users").select("role, status").eq("id", accountId).maybeSingle();
    const row = data as { role?: unknown; status?: unknown } | null;
    return row?.role === "district_manager" && row.status === "active";
  } catch {
    return false;
  }
}

/** A waiting form was deleted: HR's bell stops pointing at it. */
export async function withdrawnFromHr(instance: InstanceRow): Promise<void> {
  if (!awaitingHr(instance.hrApprovalState)) return;
  await clearRequestBells(instance.id);
}

export interface HrApprovalEntry {
  action: string;
  /** "HR" or "You" or the creator's name, never an account id. */
  by: string;
  note: string | null;
  at: string;
}

export interface HrApprovalView {
  state: HrApprovalState;
  label: string;
  requestedAt: string | null;
  waiting: string | null;
  overdue: boolean;
  /** The reader is HR and may decide now. */
  canDecide: boolean;
  /** The reader is HR and may edit the values now. */
  canEdit: boolean;
  /**
   * The reader is HR, the form was sent back for changes, and its manager has replied with a note since: HR may approve
   * it now, beside Add note (Pau, via QA, 23 Nov 2026; `approvableFromSentBack`).
   */
  canApproveSentBack: boolean;
  /**
   * Pending, but the hold is not live (the flag turned off, or no approver left): the creator may edit and finalize
   * it as an ordinary draft (`releaseStaleHold`).
   */
  released: boolean;
  /** A District Manager reading another manager's Corrective Action: where it stands, without the history and HR's notes. */
  notesPrivate?: boolean;
  history: HrApprovalEntry[];
  /**
   * CA_LEVEL_CHECK_ENABLED (HR meeting, 9 Dec 2026; Pau, 11 Dec 2026): on a Corrective Action that needs HR's decision,
   * for a reader who may see HR's tracking spreadsheet, the person's earlier steps and whether this form's level is
   * above them (`ca-level-check.ts`). Absent otherwise.
   */
  levelCheck?: CaLevelCheck;
}

/** Where a Corrective Action stands with HR, for its District Managers: no history, no notes, no decision. */
async function districtManagerView(actor: FormsActor, instance: InstanceRow, state: HrApprovalState, now: Date): Promise<HrApprovalView> {
  const { hrHoldLive } = await import("./hr-approval-approvers");
  const released = state === "pending" && !(await hrHoldLive());
  return {
    notesPrivate: true,
    released,
    state,
    label: HR_STATE_LABEL[state],
    requestedAt: instance.hrApprovalRequestedAt,
    waiting: state === "pending" ? waitingLabel(instance.hrApprovalRequestedAt, now) : null,
    overdue: state === "pending" && isOverdue(instance.hrApprovalRequestedAt, now),
    canDecide: false,
    canEdit: !released && mayEditWhileWithHr(actor, instance),
    canApproveSentBack: false,
    history: [],
  };
}

/**
 * (A Corrective Action's District Managers get `districtManagerView` while HR has it, 1 Jan 2027.)
 * The approval panel for this reader, or null — for everybody but the form's
 * creator, its sender and HR, whatever the form's state, so nobody else learns there was
 * an approval at all.
 */
export async function hrApprovalViewFor(actor: FormsActor, instance: InstanceRow, now: Date = new Date()): Promise<HrApprovalView | null> {
  const state = instance.hrApprovalState;
  if (!state) return null;
  if (!mayReadHrDecision(actor, instance)) {
    return districtManagerReadsWithHr(actor, instance) ? districtManagerView(actor, instance, state, now) : null;
  }
  const { data, error } = await getSupabaseAdmin()
    .from("form_hr_approval_events")
    .select("action, actor, note, created_at")
    .eq("instance_id", instance.id)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) throw new Error(`Could not read the approval history: ${error.message}`);
  // HR is named "HR"; the creator and anyone who sent it are named by their directory name.
  const rows = (data ?? []) as { action: string; actor: string; note: string | null; created_at: string }[];
  const approverRead = await readHrApprovers();
  const approverIds = new Set(approverRead.ok ? approverRead.approvers.map((approver) => approver.id) : []);
  const names = new Map<string, string>();
  for (const id of new Set(rows.map((row) => row.actor))) {
    /*
     * HR stays "HR" when the approver list could not be read (audit, 28 Nov 2026): only the form's creator is named
     * then, so an approver is never shown by their own name to the manager.
     */
    if (id !== actor.id && !approverIds.has(id) && (approverRead.ok || id === instance.createdBy)) names.set(id, await displayName(id));
  }
  const history = rows.map((row) => ({
    action: row.action,
    by: row.actor === actor.id ? "You" : approverIds.has(row.actor) ? "HR" : (names.get(row.actor) ?? "HR"),
    note: row.note,
    at: row.created_at,
  }));
  const hr = actor.hrApprover === true;
  const { hrHoldLive } = await import("./hr-approval-approvers");
  const released = state === "pending" && !(await hrHoldLive());
  const levelCheck = hr && (state === "pending" || state === "changes_requested") ? await caLevelCheckFor(actor, instance).catch(() => null) : null;
  return {
    ...(levelCheck ? { levelCheck } : {}),
    released,
    state,
    label: HR_STATE_LABEL[state],
    requestedAt: instance.hrApprovalRequestedAt,
    waiting: state === "pending" ? waitingLabel(instance.hrApprovalRequestedAt, now) : null,
    overdue: state === "pending" && isOverdue(instance.hrApprovalRequestedAt, now),
    canDecide: hr && state === "pending" && !released,
    // HR, and the form's creator and senders (owner, 24 Nov 2026), may change it while it waits; HR sees the changes.
    canEdit: state === "pending" && !released && (hr || (actor.verified && isCreatorOrSender(actor, instance))),
    // HR's Approve is always there on a form they sent back, replied to or not (owner, 24 Nov 2026: "keep the button
    // "approve" there always").
    canApproveSentBack: hr && instance.status === "draft" && state === "changes_requested" && hrApprovalEnabled(),
    history,
  };
}

/**
 * ============================================================================
 * THE FORMS HR HAS APPROVED (owner, 24 Nov 2026)
 * ============================================================================
 *
 * The owner: "a separate tab (not a link) for HR to see which forms she approved already for both sunnyt and bubble".
 * HR's Approved tab, newest first, with who approved each and when. HR only. An archived form is left out. Read from
 * `form_instances` (the overview view has no decision columns), with the template's name and the people's names.
 */
export interface HrApprovedRow {
  id: string;
  line: string;
  createdByName: string;
  approvedAt: string | null;
  approvedByName: string;
}

export const HR_APPROVED_LIMIT = 100;

export async function listHrApproved(actor: FormsActor, limit: number = HR_APPROVED_LIMIT): Promise<HrApprovedRow[]> {
  if (!hrApprovalEnabled() || actor.hrApprover !== true) return [];
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("form_instances")
    .select("id, template_id, employee_name, location_name, created_by, hr_approval_decided_at, hr_approval_decided_by")
    .eq("hr_approval_state", "approved")
    .is("archived_at", null)
    .order("hr_approval_decided_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Could not read the approved forms: ${error.message}`);
  const rows = (data ?? []) as {
    id: string;
    template_id: string;
    employee_name: string;
    location_name: string | null;
    created_by: string;
    hr_approval_decided_at: string | null;
    hr_approval_decided_by: string | null;
  }[];
  if (rows.length === 0) return [];
  const templates = new Map<string, string>();
  const templateIds = [...new Set(rows.map((row) => row.template_id))];
  const { data: templateRows } = await supabase.from("form_templates").select("id, name").in("id", templateIds);
  for (const row of (templateRows ?? []) as { id: string; name: string }[]) templates.set(row.id, row.name);
  const people = [...new Set(rows.flatMap((row) => [row.created_by, row.hr_approval_decided_by ?? ""]).filter(Boolean))];
  const names = new Map<string, string>();
  const users = await supabase.from("app_users").select("id, display_name").in("id", people);
  for (const user of (users.data ?? []) as { id: string; display_name: string | null }[]) {
    if (user.display_name) names.set(user.id, user.display_name);
  }
  return rows.map((row) => ({
    id: row.id,
    line: formLine({ templateName: templates.get(row.template_id) ?? "Form", employeeName: row.employee_name, locationName: row.location_name }),
    createdByName: names.get(row.created_by) ?? "A manager",
    approvedAt: row.hr_approval_decided_at,
    approvedByName: row.hr_approval_decided_by === actor.id ? "You" : (row.hr_approval_decided_by && names.get(row.hr_approval_decided_by)) || "HR",
  }));
}

export interface HrQueueRow {
  id: string;
  line: string;
  templateName: string;
  employeeName: string;
  locationName: string | null;
  createdBy: string;
  createdByName: string;
  state: HrApprovalState;
  requestedAt: string | null;
  waiting: string;
  overdue: boolean;
  /**
   * Sent back for changes, and its manager has replied with a note since (Pau, via QA, 23 Nov 2026): the row reads
   * "Manager replied to changes", counts in Pending HR approval, and HR may approve it (`approvableFromSentBack`).
   */
  managerReplied: boolean;
}

/** A row that needs HR's decision now: waiting for them, or sent back and replied to. What "Pending HR approval (N)" counts. */
export function needsHrDecision(row: Pick<HrQueueRow, "state" | "managerReplied">): boolean {
  return row.state === "pending" || row.managerReplied;
}

/**
 * HR's tab: every form waiting for them, oldest first, then the ones they sent
 * back or rejected that the manager has not sent again. Empty for anybody but
 * an HR approver, and with the flag off.
 */
export async function listHrQueue(actor: FormsActor, now: Date = new Date()): Promise<HrQueueRow[]> {
  if (!hrApprovalEnabled() || actor.hrApprover !== true) return [];
  const { data, error } = await getSupabaseAdmin()
    .from("form_instance_overview")
    .select("id, template_name, employee_name, location_name, created_by, hr_approval_state, hr_approval_requested_at, hr_approval_requested_by, hr_approval_senders")
    .in("hr_approval_state", ["pending", "changes_requested", "rejected"])
    .eq("status", "draft")
    .order("hr_approval_requested_at", { ascending: true })
    .limit(500);
  if (error) throw new Error(`Could not read the forms waiting for approval: ${error.message}`);
  const rows = (data ?? []) as {
    id: string;
    template_name: string | null;
    employee_name: string;
    location_name: string | null;
    created_by: string;
    hr_approval_state: HrApprovalState;
    hr_approval_requested_at: string | null;
    hr_approval_requested_by: string | null;
    hr_approval_senders: string[] | null;
  }[];
  /* Which sent-back forms the manager has replied to since (one read for all of them). */
  const replied = new Set<string>();
  const sentBack = rows.filter((row) => row.hr_approval_state === "changes_requested");
  if (sentBack.length > 0) {
    const { data: eventData, error: eventError } = await getSupabaseAdmin()
      .from("form_hr_approval_events")
      .select("instance_id, action, actor, created_at")
      .in("instance_id", sentBack.map((row) => row.id))
      .order("created_at", { ascending: true })
      .limit(5000);
    if (eventError) throw new Error(`Could not read the approval history: ${eventError.message}`);
    const byForm = new Map<string, { action: string; actor: string; at: string }[]>();
    for (const event of (eventData ?? []) as { instance_id: string; action: string; actor: string; created_at: string }[]) {
      const list = byForm.get(event.instance_id) ?? [];
      list.push({ action: event.action, actor: event.actor, at: event.created_at });
      byForm.set(event.instance_id, list);
    }
    for (const row of sentBack) {
      const facts = { createdBy: row.created_by, hrApprovalState: row.hr_approval_state, hrApprovalRequestedBy: row.hr_approval_requested_by, hrApprovalSenders: row.hr_approval_senders ?? [] };
      if (approvableFromSentBack(facts, byForm.get(row.id) ?? [])) replied.add(row.id);
    }
  }
  const creators = [...new Set(rows.map((row) => row.created_by))];
  const names = new Map<string, string>();
  if (creators.length > 0) {
    const users = await getSupabaseAdmin().from("app_users").select("id, display_name").in("id", creators);
    for (const user of (users.data ?? []) as { id: string; display_name: string | null }[]) {
      if (user.display_name) names.set(user.id, user.display_name);
    }
  }
  // Waiting for HR first, then sent back and replied to (both need HR now), then the ones waiting on the manager.
  const order = (row: { state: HrApprovalState; managerReplied: boolean }) =>
    row.state === "pending" ? 0 : row.managerReplied ? 1 : row.state === "changes_requested" ? 2 : row.state === "rejected" ? 3 : 4;
  return rows
    .map((row) => ({
      id: row.id,
      line: formLine({ templateName: row.template_name ?? "", employeeName: row.employee_name, locationName: row.location_name }),
      templateName: row.template_name ?? "Form",
      employeeName: row.employee_name,
      locationName: row.location_name,
      createdBy: row.created_by,
      createdByName: names.get(row.created_by) ?? "A manager",
      state: row.hr_approval_state,
      requestedAt: row.hr_approval_requested_at,
      waiting: waitingLabel(row.hr_approval_requested_at, now),
      overdue: row.hr_approval_state === "pending" && isOverdue(row.hr_approval_requested_at, now),
      managerReplied: replied.has(row.id),
    }))
    .sort((a, b) => order(a) - order(b));
}

/** HR's count for the Overview card and the tab badge. A read that failed is null here (see `readHrQueueSummary`). */
export async function hrQueueSummary(actor: FormsActor, now: Date = new Date()): Promise<{ pending: number; overdue: number } | null> {
  try {
    return await readHrQueueSummary(actor, now);
  } catch {
    return null;
  }
}

/**
 * The same count, but a failed read THROWS instead of reading as nothing (owner, 29 Nov 2026): the 6 AM reminder must
 * not count "the queue could not be read" as "nothing pending" (`hr-approval-reminders.ts`). Null only when the flag
 * is off or the reader is not an approver.
 */
export async function readHrQueueSummary(actor: FormsActor, now: Date = new Date()): Promise<{ pending: number; overdue: number } | null> {
  if (!hrApprovalEnabled() || actor.hrApprover !== true) return null;
  const rows = await listHrQueue(actor, now);
  /*
   * Pau (via QA, 23 Nov 2026): the tab read "Pending HR approval (0)" with a sent-back form the manager had replied to
   * listed under it. The number is every row that needs HR's decision now: waiting for them, or replied to.
   */
  const pending = rows.filter(needsHrDecision);
  return { pending: pending.length, overdue: pending.filter((row) => row.overdue).length };
}

export interface MyHrFormRow {
  id: string;
  line: string;
  /** The same line without the employee's name, for someone who may not see it (the calendar). */
  bareLine?: string;
  /** Who created the form (an account id). */
  createdBy?: string | null;
  state: HrApprovalState;
  label: string;
  requestedAt: string | null;
}

/** The forms this manager created or sent to HR that are not approved yet, newest first. Only ever theirs. */
/** An account id as it may appear inside a PostgREST filter; anything else reads nothing. */
const SAFE_ID = /^[A-Za-z0-9:_-]{1,120}$/;

export async function listMyFormsWithHr(actor: FormsActor): Promise<MyHrFormRow[]> {
  if (!hrApprovalEnabled() || !actor.verified || !SAFE_ID.test(actor.id)) return [];
  const { data, error } = await getSupabaseAdmin()
    .from("form_instance_overview")
    .select("id, template_name, employee_name, location_name, hr_approval_state, hr_approval_requested_at, created_by")
    .or(`created_by.eq."${actor.id}",hr_approval_senders.cs.{"${actor.id}"}`)
    .in("hr_approval_state", ["pending", "changes_requested", "rejected"])
    .eq("status", "draft")
    .order("hr_approval_requested_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(`Could not read your forms with HR: ${error.message}`);
  return ((data ?? []) as {
    id: string;
    template_name: string | null;
    employee_name: string;
    location_name: string | null;
    hr_approval_state: HrApprovalState;
    hr_approval_requested_at: string | null;
    created_by?: string | null;
  }[]).map((row) => ({
    id: row.id,
    line: formLine({ templateName: row.template_name ?? "", employeeName: row.employee_name, locationName: row.location_name }),
    bareLine: [row.template_name ?? "Form", row.location_name].filter(Boolean).join(" · "),
    createdBy: row.created_by ?? null,
    state: row.hr_approval_state,
    label: HR_STATE_LABEL[row.hr_approval_state],
    requestedAt: row.hr_approval_requested_at,
  }));
}

/**
 * THE CORRECTIVE ACTIONS HR HAS AT A DISTRICT MANAGER'S SALONS (Pau, 1 Jan 2027), newest first: waiting, sent back or
 * rejected, made by somebody else (their own are `listMyFormsWithHr`). Empty for every other reader. The state only:
 * never HR's note, nor that the manager replied to one.
 */
export async function listDistrictFormsWithHr(actor: FormsActor): Promise<MyHrFormRow[]> {
  if (!hrApprovalEnabled() || !actor.verified || actor.role !== "district_manager" || actor.hrApprover === true || !actor.visibility) return [];
  const everywhere = actor.visibility.level === "global";
  const locationIds = everywhere ? [] : authorizedSalonIds(actor.visibility);
  if (!everywhere && locationIds.length === 0) return [];
  let query = getSupabaseAdmin()
    .from("form_instance_overview")
    .select("id, template_name, employee_name, location_name, created_by, hr_approval_state, hr_approval_requested_at, hr_approval_senders")
    .eq("template_key", CORRECTIVE_ACTION_KEY)
    .in("hr_approval_state", ["pending", "changes_requested", "rejected"])
    .eq("status", "draft");
  if (!everywhere) query = query.in("location_id", locationIds);
  const { data, error } = await query.order("hr_approval_requested_at", { ascending: false }).limit(100);
  if (error) throw new Error(`Could not read the Corrective Actions with HR: ${error.message}`);
  return ((data ?? []) as {
    id: string;
    template_name: string | null;
    employee_name: string;
    location_name: string | null;
    created_by: string;
    hr_approval_state: HrApprovalState;
    hr_approval_requested_at: string | null;
    hr_approval_senders?: string[] | null;
  }[])
    .filter((row) => !isCreatorOrSender(actor, { createdBy: row.created_by, hrApprovalSenders: row.hr_approval_senders ?? [] }))
    .filter((row) => !hiddenAsPrivate(actor, { createdBy: row.created_by }))
    .map((row) => ({
      id: row.id,
      line: formLine({ templateName: row.template_name ?? "", employeeName: row.employee_name, locationName: row.location_name }),
      state: row.hr_approval_state,
      label: HR_STATE_LABEL[row.hr_approval_state],
      requestedAt: row.hr_approval_requested_at,
    }));
}

export interface HrDecidedRow extends MyHrFormRow {
  /** HR's latest note to this manager on the form, if any. */
  latestNote: string | null;
}

/**
 * What the AI may read about HR approval for this asker (`read_hr_approvals`, CLAUDE.md rule 5): HR gets their queue;
 * anybody else gets only the forms THEY created that went to HR — waiting, sent back, rejected, or approved in the last
 * 30 days — with HR's latest note on each. Never another manager's form, never another manager's note.
 */
/**
 * THE SIBLING APP'S QUEUE FOR THE AI (owner, 23 Nov 2026: HR sees both apps' queues). Null when the sibling link is not
 * configured (no SIBLING_HR_SECRET); "unavailable" when the sibling did not answer. Asked with this approver's own
 * account email only.
 */
export type SiblingHrRead =
  | null
  | "unavailable"
  | {
      app: string;
      approver: boolean;
      forms: { line: string; from: string; state: HrApprovalState; requestedAt: string | null; waiting: string; overdue: boolean; managerReplied: boolean }[];
      /** The forms HR approved there, newest first (owner, 24 Nov 2026: the Approved tab, for both apps). */
      approved: { line: string; from: string; approvedAt: string | null; approvedBy: string }[];
    };

async function siblingHrReadFor(subject: string): Promise<SiblingHrRead> {
  try {
    const { accountEmail } = await import("./hr-approval-approvers");
    const email = await accountEmail(subject);
    if (!email) return null;
    const { fetchSiblingHrQueue } = await import("@/lib/partner/sibling-hr-queue");
    const sibling = await fetchSiblingHrQueue(email);
    if (sibling.status === "off") return null;
    if (sibling.status === "error") return "unavailable";
    return {
      app: sibling.app,
      approver: sibling.approver,
      forms: sibling.forms.map(({ line, from, state, requestedAt, waiting, overdue, managerReplied }) => ({ line, from, state, requestedAt, waiting, overdue, managerReplied })),
      approved: sibling.approved.map(({ line, from, approvedAt, approvedBy }) => ({ line, from, approvedAt, approvedBy })),
    };
  } catch {
    return "unavailable";
  }
}

/**
 * CA_LEVEL_CHECK_ENABLED (Pau, 11 Dec 2026: "should always reference to the Sheet"): the level check of every Corrective
 * Action that needs HR's decision now, by form id, for the AI's read_hr_approvals. Null when the check is off or does
 * not apply to this reader; a form whose check could not be made is left out.
 */
async function levelChecksForQueue(actor: FormsActor, queue: readonly HrQueueRow[]): Promise<Record<string, CaLevelCheck> | null> {
  if (!caLevelCheckEnabled() || !mayUseHrTrackingSheet(actor)) return null;
  const ids = queue.filter(needsHrDecision).map((row) => row.id);
  if (ids.length === 0) return {};
  const { data, error } = await getSupabaseAdmin()
    .from("form_instance_overview")
    .select("id, template_key, employee_name, form_date, location_id")
    .in("id", ids.slice(0, 50));
  if (error) return null;
  const checks: Record<string, CaLevelCheck> = {};
  await Promise.all(
    ((data ?? []) as { id: string; template_key: string; employee_name: string; form_date: string; location_id: string | null }[]).map(async (row) => {
      const check = await caLevelCheckFor(actor, { id: row.id, templateKey: row.template_key, employeeName: row.employee_name, formDate: row.form_date, locationId: row.location_id }).catch(() => null);
      if (check) checks[row.id] = check;
    }),
  );
  return checks;
}

export async function readHrApprovalsFor(subject: string, verified: boolean, now: Date = new Date(), email?: string, /** The same person as the forms are read under them: a District Manager's salons. */ reader?: FormsActor | null): Promise<
  | { kind: "off" }
  | { kind: "hr"; queue: HrQueueRow[]; sibling: SiblingHrRead; approved: HrApprovedRow[]; levelChecks?: Record<string, CaLevelCheck> }
  | { kind: "manager"; forms: HrDecidedRow[]; district?: { forms: MyHrFormRow[]; drafts: CaDraftRow[]; incomplete: boolean } }
> {
  if (!hrApprovalEnabled() || !verified || !subject || !SAFE_ID.test(subject)) return { kind: "off" };
  const { resolveHrApprover } = await import("./hr-approval-approvers");
  const hrApprover = await resolveHrApprover(subject);
  const actor: FormsActor = { id: subject, role: null, verified: true, scope: null, visibility: null, hrApprover, ...(email ? { email } : {}) };
  if (hrApprover) {
    const [queue, sibling, approved] = await Promise.all([listHrQueue(actor, now), siblingHrReadFor(subject), listHrApproved(actor, 20)]);
    const levelChecks = await levelChecksForQueue(actor, queue);
    return { kind: "hr", queue, sibling, approved, ...(levelChecks ? { levelChecks } : {}) };
  }

  const supabase = getSupabaseAdmin();
  const open = await listMyFormsWithHr(actor);
  const since = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const approved = await supabase
    .from("form_instance_overview")
    .select("id, template_name, employee_name, location_name, hr_approval_state, hr_approval_requested_at, created_by")
    .or(`created_by.eq."${subject}",hr_approval_senders.cs.{"${subject}"}`)
    .eq("hr_approval_state", "approved")
    .gte("updated_at", since)
    .order("updated_at", { ascending: false })
    .limit(20);
  if (approved.error) throw new Error(`Could not read your approved forms: ${approved.error.message}`);
  const approvedRows: MyHrFormRow[] = ((approved.data ?? []) as {
    id: string;
    template_name: string | null;
    employee_name: string;
    location_name: string | null;
    hr_approval_requested_at: string | null;
  }[]).map((row) => ({
    id: row.id,
    line: formLine({ templateName: row.template_name ?? "", employeeName: row.employee_name, locationName: row.location_name }),
    state: "approved",
    label: HR_STATE_LABEL.approved,
    requestedAt: row.hr_approval_requested_at,
  }));
  const rows = [...open, ...approvedRows];
  const notes = new Map<string, string>();
  if (rows.length > 0) {
    const events = await supabase
      .from("form_hr_approval_events")
      .select("instance_id, actor, note, created_at")
      .in("instance_id", rows.map((row) => row.id))
      .neq("actor", subject)
      .not("note", "is", null)
      .order("created_at", { ascending: true })
      .limit(500);
    for (const event of (events.data ?? []) as { instance_id: string; note: string | null }[]) {
      if (event.note) notes.set(event.instance_id, event.note);
    }
  }
  const district =
    reader?.id === subject && reader.role === "district_manager"
      ? { district: { forms: await listDistrictFormsWithHr(reader), drafts: await (await import("./ca-draft-review")).listDistrictCaDrafts(reader), incomplete: reader.visibilityIncomplete === true } }
      : {};
  return { kind: "manager", forms: rows.map((row) => ({ ...row, latestNote: notes.get(row.id) ?? null })), ...district };
}
