import { envFlag } from "@/lib/config/chat-quality-flags";

/**
 * ============================================================================
 * HR APPROVAL — THE RULES, WITH NO DATABASE IN THEM
 * ============================================================================
 *
 * Owner request, 23 Nov 2026: every form except the Coaching Form waits for HR
 * after the manager presses "Finalize and send for approval". HR approves (the
 * form is then finalized exactly as before), rejects, or sends it back for
 * changes, each with a note, and may edit it meanwhile.
 *
 *   pending            sent; waiting for HR. Nobody but HR may change it.
 *   changes_requested  HR sent it back. The creator edits and sends it again.
 *   rejected           HR rejected it. The creator may change it and send it again.
 *   approved           HR approved it; the form was finalized at that moment.
 *
 * WHILE A FORM IS NOT APPROVED IT IS A DRAFT (`status = 'draft'`), so every
 * existing rule already treats it as not on file: it is not a prior warning,
 * the chat does not call it filed, and there is no final PDF.
 *
 * WHO KNOWS IT EXISTS (owner, 23 Nov 2026: "only me and HR can see its
 * waiting and im the only one to see HR's note or approval"; and later the same
 * day: anyone who can open the draft may send it, and the sender sees it too).
 * While a form is pending, sent back or rejected, only the manager who created
 * it, whoever sent it, and HR may see it at all — not their District or Regional Manager, not an administrator.
 * ONE EXCEPTION since 1 Jan 2027 (Pau: "ALL district manager should see"): a Corrective Action, for the District
 * Managers of its salon (`districtManagerReadsWithHr`): the form and where it stands, never HR's notes.
 * HR's notes and decision are served only to the creator, the sender and HR, ever.
 *
 * FORMS_HR_APPROVAL_ENABLED turns the step on. Off, Finalize finalizes as it
 * always did. A form already carrying an approval state stays hidden by the
 * rule below whether or not the flag is on: turning the flag off never
 * publishes a form HR has not approved.
 */

export const HR_APPROVAL_FLAG = "FORMS_HR_APPROVAL_ENABLED";

export function hrApprovalEnabled(): boolean {
  return envFlag(HR_APPROVAL_FLAG);
}

export type HrApprovalState = "pending" | "changes_requested" | "rejected" | "approved";

export type HrDecision = "approve" | "reject" | "send_back";

const STATES: readonly HrApprovalState[] = ["pending", "changes_requested", "rejected", "approved"];

export function asHrApprovalState(value: unknown): HrApprovalState | null {
  return typeof value === "string" && (STATES as readonly string[]).includes(value) ? (value as HrApprovalState) : null;
}

/**
 * THE ONE EXEMPTION, BY THE TEMPLATE'S OWN PERMISSION — never by its layout.
 * The Demotion Form and the Position Transfer Form share the Coaching Form's
 * layout (`layoutFamily: "coaching"`), so a layout test would let them skip HR.
 * `create_coaching_form` is held by exactly the Coaching Form and the Follow-Up
 * Coaching Form (`hr-approval-routing.test.ts` lists every template).
 */
export const HR_EXEMPT_PERMISSIONS: ReadonlySet<string> = new Set(["create_coaching_form"]);

/** Whether a form made from this template waits for HR when it is finalized. */
export function templateRoutesToHr(requiredPermission: string | null | undefined): boolean {
  if (typeof requiredPermission !== "string" || requiredPermission.length === 0) return true;
  return !HR_EXEMPT_PERMISSIONS.has(requiredPermission);
}

/** A form HR has not approved yet: hidden from everyone but its creator and HR. */
export function awaitingHr(state: HrApprovalState | null | undefined): boolean {
  return state === "pending" || state === "changes_requested" || state === "rejected";
}

/**
 * What the chat says when it is asked to change a form that is waiting for HR (owner, 24 Nov 2026: "the chat should say
 * "waiting for HR approval" instead of a general save error"). The chat never writes a held form; the form itself does.
 */
export const WAITING_FOR_HR_CHAT_REPLY =
  "This form is waiting for HR approval, so I didn't change it from chat. You can still edit it on the form itself, and HR will see the updated version.";

/** Only `pending` freezes the form for its creator; sent back or rejected, they may change it and send it again. */
export function heldForHr(state: HrApprovalState | null | undefined): boolean {
  return state === "pending";
}

export interface HrReader {
  id: string;
  /** This reader approves forms as HR (`form_hr_approvers`). Absent means no. */
  hrApprover?: boolean;
  /** With `verified`, what makes a District Manager one (`districtManagerReadsWithHr`). Absent means no. */
  role?: string | null;
  verified?: boolean;
}

/** The Corrective Action Form's template. */
export const CORRECTIVE_ACTION_KEY = "dpoa";

/**
 * ============================================================================
 * A DISTRICT MANAGER SEES THE CORRECTIVE ACTIONS HR HAS (Pau, 1 Jan 2027: "ALL district manager should see")
 * ============================================================================
 *
 * A District Manager wrote: "I am unable to view CA's unless they have already been finalized. This prevents me from
 * viewing them prior to HR if any edits need done." While a Corrective Action is waiting for HR, sent back or rejected,
 * every District Manager of its salon may open it, edit it, and read where it stands. HR's notes, and who sent it, stay
 * with the creator, the senders and HR (`mayReadHrDecision`).
 *
 * This lifts only the "nobody knows it exists" rule. WHICH salons is not decided here: `actorMaySeeInstance` still holds
 * the reader to the salons they cover, and to the private-creator rule before that. Corrective Actions only.
 */
export function districtManagerReadsWithHr(
  reader: HrReader,
  instance: { templateKey?: string | null; hrApprovalState?: HrApprovalState | null },
): boolean {
  return (
    reader.verified === true &&
    reader.role === "district_manager" &&
    instance.templateKey === CORRECTIVE_ACTION_KEY &&
    awaitingHr(instance.hrApprovalState ?? null)
  );
}

/** How an unsent Corrective Action reads everywhere (1 Jan 2027). */
export const UNSENT_CA_LABEL = "Draft (not sent to HR)";

/** A Corrective Action saved and never sent with "Finalize and send for approval". */
export function isUnsentCorrectiveAction(instance: { templateKey?: string | null; status?: string; hrApprovalState?: HrApprovalState | null }): boolean {
  return instance.templateKey === CORRECTIVE_ACTION_KEY && instance.status === "draft" && !instance.hrApprovalState;
}

/** Where a form stands before HR approved it, in words: with HR, or an unsent Corrective Action. Null: neither. */
export function hrStatusLabel(instance: { templateKey?: string | null; status?: string; hrApprovalState?: HrApprovalState | null }): string | null {
  if (awaitingHr(instance.hrApprovalState ?? null)) return HR_STATE_LABEL[instance.hrApprovalState!];
  return hrApprovalEnabled() && isUnsentCorrectiveAction(instance) ? UNSENT_CA_LABEL : null;
}

/**
 * A District Manager sees and edits another manager's Corrective Action before HR approves it (1 Jan 2027), but does not
 * delete one they did not create, even after resending it. The one rule for the route's refusal and for the screens, which offer no Delete then (QA, 1 Jan 2027).
 */
export function deleteHeldForDistrictManager(
  reader: HrReader,
  instance: { createdBy: string; templateKey?: string | null; status?: string },
): boolean {
  return (
    hrApprovalEnabled() &&
    reader.hrApprover !== true &&
    reader.verified === true &&
    reader.role === "district_manager" &&
    instance.templateKey === CORRECTIVE_ACTION_KEY &&
    instance.status === "draft" &&
    instance.createdBy !== reader.id
  );
}

/**
 * Whether this reader must not learn that this form exists. Applied before
 * every other visibility rule, global and administrators included.
 */
export function hiddenWhileAwaitingHr(
  reader: HrReader,
  instance: { createdBy: string; templateKey?: string | null; hrApprovalState?: HrApprovalState | null; hrApprovalRequestedBy?: string | null; hrApprovalSenders?: readonly string[] },
): boolean {
  if (!awaitingHr(instance.hrApprovalState ?? null)) return false;
  if (isCreatorOrSender(reader, instance)) return false;
  if (districtManagerReadsWithHr(reader, instance)) return false;
  return reader.hrApprover !== true;
}

/**
 * The form's creator, or whoever sent it to HR (owner, 23 Nov 2026: "anyone who can open the draft can send it, and
 * the sender and the person who started it both see the status and Colene's note").
 */
export function isCreatorOrSender(
  reader: HrReader,
  instance: { createdBy: string; hrApprovalRequestedBy?: string | null; hrApprovalSenders?: readonly string[] },
): boolean {
  if (instance.createdBy === reader.id) return true;
  if (instance.hrApprovalRequestedBy && instance.hrApprovalRequestedBy === reader.id) return true;
  // Everyone who has ever sent it, not only the latest (owner, 23 Nov 2026: the Salon Director keeps seeing it).
  return (instance.hrApprovalSenders ?? []).includes(reader.id);
}

/** Whether this reader may see HR's decision and notes on this form: its creator, its sender and HR, nobody else. */
export function mayReadHrDecision(
  reader: HrReader,
  instance: { createdBy: string; hrApprovalState?: HrApprovalState | null; hrApprovalRequestedBy?: string | null; hrApprovalSenders?: readonly string[] },
): boolean {
  if (!instance.hrApprovalState) return false;
  return isCreatorOrSender(reader, instance) || reader.hrApprover === true;
}

/**
 * ============================================================================
 * "APPROVED" IS SHOWN TO EVERYONE WHO CAN SEE THE FORM (HR and Pau, 9–11 Dec 2026)
 * ============================================================================
 *
 * A Salon Director could not tell that a Corrective Action another manager made had been approved: "Approved by HR"
 * went only to the creator, its senders and HR (`mayReadHrDecision`), so to everybody else an approved CA read as an
 * ordinary finalized form. With FORMS_HR_APPROVED_SHOWN_TO_ALL_ENABLED on, a form HR APPROVED says so to every reader
 * who may see the form at all (Form Monitoring's row and filter, the employee search, the API's row and the AI's
 * find_past_forms). Only the outcome: who sent it, when, HR's notes and the approval record page stay with the
 * creator, the senders and HR. Waiting, sent back and rejected stay private as before. Off, nothing changes.
 */
export const HR_APPROVED_SHOWN_TO_ALL_FLAG = "FORMS_HR_APPROVED_SHOWN_TO_ALL_ENABLED";

export function hrApprovedShownToAllEnabled(): boolean {
  return envFlag(HR_APPROVED_SHOWN_TO_ALL_FLAG);
}

/** Whether this reader is told this form was approved by HR (the outcome only; `mayReadHrDecision` for the rest). */
export function mayReadHrApproved(
  reader: HrReader,
  instance: { createdBy: string; hrApprovalState?: HrApprovalState | null; hrApprovalRequestedBy?: string | null; hrApprovalSenders?: readonly string[] },
): boolean {
  if (instance.hrApprovalState !== "approved") return false;
  return mayReadHrDecision(reader, instance) || hrApprovedShownToAllEnabled();
}

/**
 * ============================================================================
 * APPROVE FROM "SENT BACK", ONCE THE MANAGER HAS REPLIED (Pau, via QA, 23 Nov 2026)
 * ============================================================================
 *
 * "when manager replies in note, there should be approve button here": HR need not wait for the manager to finalize
 * again. A form HR sent back for changes may be approved once its creator or a sender has added a note AFTER HR's
 * latest send-back; the approval is the same one as from pending (finalized and approved in one write). A form sent
 * back with no reply yet, a rejected form, or a reply older than the latest send-back is not approvable this way.
 */
export interface HrApprovalEventFact {
  readonly action: string;
  readonly actor: string;
  readonly at: string;
}

export function approvableFromSentBack(
  instance: { createdBy: string; hrApprovalState?: HrApprovalState | null; hrApprovalRequestedBy?: string | null; hrApprovalSenders?: readonly string[] },
  events: readonly HrApprovalEventFact[],
): boolean {
  if (instance.hrApprovalState !== "changes_requested") return false;
  const ordered = [...events].sort((a, b) => a.at.localeCompare(b.at));
  let sentBackAt = -1;
  ordered.forEach((event, index) => {
    if (event.action === "changes_requested") sentBackAt = index;
  });
  if (sentBackAt < 0) return false;
  /*
   * THE MANAGER'S REPLY is a note OR an edit by the creator or a sender after HR's latest send-back (owner, 24 Nov
   * 2026, asked "Do you want editing alone to count as a reply too?": "yeh"). HR's own notes and edits never count.
   */
  return ordered
    .slice(sentBackAt + 1)
    .some((event) => (event.action === "commented" || event.action === "edited") && isCreatorOrSender({ id: event.actor }, instance));
}

export const HR_STATE_LABEL: Record<HrApprovalState, string> = {
  pending: "Waiting for HR approval",
  changes_requested: "Sent back by HR for changes",
  rejected: "Rejected by HR",
  approved: "Approved by HR",
};

/*
 * ============================================================================
 * TIME — CENTRAL, WEEKDAYS
 * ============================================================================
 *
 * The owner's reminders are "weekdays, 6 AM until 5 PM" Central, whatever the
 * deployment's business zone is set to, so these read America/Chicago directly.
 * A form is OVERDUE once one business day has passed since it was sent (owner,
 * 23 Nov 2026: "1 business day waiting"): sent Monday 10:00, overdue Tuesday
 * 10:00; sent Friday 15:00, overdue Monday 15:00; sent on a weekend, the clock
 * starts Monday 00:00, so overdue Tuesday 00:00.
 */
export const HR_REMINDER_ZONE = "America/Chicago";
export const HR_REMINDER_HOUR = 6;

interface LocalMoment {
  /** yyyy-mm-dd in Central time. */
  date: string;
  /** Minutes since local midnight. */
  minutes: number;
  /** 0 = Sunday. */
  weekday: number;
}

export function centralMoment(at: Date): LocalMoment {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: HR_REMINDER_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === type)?.value ?? "";
  const date = `${part("year")}-${part("month")}-${part("day")}`;
  return {
    date,
    minutes: Number(part("hour")) * 60 + Number(part("minute")),
    weekday: new Date(`${date}T00:00:00Z`).getUTCDay(),
  };
}

function shiftDate(date: string, days: number): string {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

function weekdayOfDate(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

function isWeekend(date: string): boolean {
  const day = weekdayOfDate(date);
  return day === 0 || day === 6;
}

function nextBusinessDate(date: string): string {
  let next = shiftDate(date, 1);
  while (isWeekend(next)) next = shiftDate(next, 1);
  return next;
}

/** When a form sent at `requestedAt` becomes overdue, as a Central date and minute of the day. */
export function overdueFrom(requestedAt: Date): { date: string; minutes: number } {
  const sent = centralMoment(requestedAt);
  let startDate = sent.date;
  let startMinutes = sent.minutes;
  if (isWeekend(startDate)) {
    while (isWeekend(startDate)) startDate = shiftDate(startDate, 1);
    startMinutes = 0;
  }
  return { date: nextBusinessDate(startDate), minutes: startMinutes };
}

export function isOverdue(requestedAt: string | Date | null | undefined, now: Date = new Date()): boolean {
  if (!requestedAt) return false;
  const sent = requestedAt instanceof Date ? requestedAt : new Date(requestedAt);
  if (Number.isNaN(sent.getTime())) return false;
  const due = overdueFrom(sent);
  const current = centralMoment(now);
  return current.date > due.date || (current.date === due.date && current.minutes >= due.minutes);
}

/** Business days (Monday to Friday, Central) from the day it was sent to today; 0 on the day it was sent. */
export function businessDaysWaiting(requestedAt: string | Date | null | undefined, now: Date = new Date()): number {
  if (!requestedAt) return 0;
  const sent = requestedAt instanceof Date ? requestedAt : new Date(requestedAt);
  if (Number.isNaN(sent.getTime())) return 0;
  const from = centralMoment(sent).date;
  const to = centralMoment(now).date;
  let days = 0;
  for (let date = from; date < to; date = shiftDate(date, 1)) {
    const next = shiftDate(date, 1);
    if (!isWeekend(next)) days += 1;
  }
  return days;
}

/** "Waiting 2 business days" — what HR's tab and the chat both say. */
export function waitingLabel(requestedAt: string | Date | null | undefined, now: Date = new Date()): string {
  const days = businessDaysWaiting(requestedAt, now);
  if (days === 0) return "Sent today";
  return `Waiting ${days} business day${days === 1 ? "" : "s"}`;
}

/**
 * Whether the daily reminder is due at this moment: a weekday, 6 o'clock in
 * Central. The cron runs at 11:00 and 12:00 UTC (6 AM in CDT and in CST), so
 * exactly one of the two runs is 6 o'clock local whatever the season.
 */
export function reminderDueAt(now: Date): { due: boolean; localDate: string } {
  const moment = centralMoment(now);
  const weekday = moment.weekday >= 1 && moment.weekday <= 5;
  return { due: weekday && Math.floor(moment.minutes / 60) === HR_REMINDER_HOUR, localDate: moment.date };
}

/*
 * THE DRAFT LOOKUPS. A chat turn reuses "the conversation's draft" by reading
 * `status = 'draft'` rows; a form waiting for HR is still a draft, so those
 * reads also leave it out. PostgREST `or` filters, applied only while the flag
 * is on (which is also what says the column exists).
 */
/** Leaves out a form waiting for HR (`pending`); a form sent back or rejected stays its creator's to change. */
export const NOT_HELD_FOR_HR_FILTER = "hr_approval_state.is.null,hr_approval_state.neq.pending";
/** Leaves out every form HR has not approved: for a lookup that is not limited to the reader's own forms. */
export const NOT_AWAITING_HR_FILTER = "hr_approval_state.is.null,hr_approval_state.eq.approved";

/** A draft lookup without the forms waiting for HR; unchanged while the flag is off. */
export function withoutHeldForHr<Q extends { or(filters: string): Q }>(query: Q): Q {
  return hrApprovalEnabled() ? query.or(NOT_HELD_FOR_HR_FILTER) : query;
}

/** A draft lookup without any form HR has not approved; unchanged while the flag is off. */
export function withoutAwaitingHr<Q extends { or(filters: string): Q }>(query: Q): Q {
  return hrApprovalEnabled() ? query.or(NOT_AWAITING_HR_FILTER) : query;
}

/** Whether this draft may be written by its creator or the chat: a draft, and not waiting for HR. */
export function editableDraft(instance: { status: string; hrApprovalState?: HrApprovalState | null }): boolean {
  return instance.status === "draft" && !heldForHr(instance.hrApprovalState ?? null);
}

/** The code `HeldForHrError` (instances.ts) carries; routes recognise the refusal by it, without importing the class. */
export const HELD_FOR_HR = "HELD_FOR_HR";

export function isHeldForHr(error: unknown): error is Error & { code: typeof HELD_FOR_HR } {
  return error instanceof Error && (error as { code?: unknown }).code === HELD_FOR_HR;
}

/*
 * ============================================================================
 * WHAT THE API SENDS ABOUT HR, TO WHOM (owner, 23 Nov 2026: "are u sure this doesnt leak information, that other
 * people cant see what a certain manager created?")
 * ============================================================================
 *
 * Every form row carries its approval columns. A reader who may not see HR's decision (anyone but the creator, a
 * sender or HR: `mayReadHrDecision`) gets them blank, so an approved form reads as an ordinary finalized one in
 * the JSON too, not only on screen. Applied at every forms route that returns a row.
 */
export interface HrApprovalColumns {
  createdBy: string;
  templateKey?: string | null;
  hrApprovalState?: HrApprovalState | null;
  hrApprovalRequestedAt?: string | null;
  hrApprovalRequestedBy?: string | null;
  hrApprovalSenders?: readonly string[];
}

export function redactHrApproval<T extends HrApprovalColumns>(reader: HrReader, row: T): T {
  if (mayReadHrDecision(reader, row)) return row;
  // A District Manager reads that a Corrective Action is with HR, and since when; not who sent it.
  if (districtManagerReadsWithHr(reader, row)) return { ...row, hrApprovalRequestedBy: null, hrApprovalSenders: [] };
  // FORMS_HR_APPROVED_SHOWN_TO_ALL_ENABLED: the outcome "approved" is kept; who sent it, and when, are not.
  if (mayReadHrApproved(reader, row)) {
    return { ...row, hrApprovalState: "approved", hrApprovalRequestedAt: null, hrApprovalRequestedBy: null, hrApprovalSenders: [] };
  }
  const carries = Boolean(row.hrApprovalState || row.hrApprovalRequestedAt || row.hrApprovalRequestedBy || row.hrApprovalSenders?.length);
  if (!carries) return row;
  return { ...row, hrApprovalState: null, hrApprovalRequestedAt: null, hrApprovalRequestedBy: null, hrApprovalSenders: [] };
}

/** The same, for a loaded form (`{ instance, … }`). */
export function redactLoadedHrApproval<L extends { instance: HrApprovalColumns }>(reader: HrReader, loaded: L): L {
  const instance = redactHrApproval(reader, loaded.instance);
  return instance === loaded.instance ? loaded : { ...loaded, instance };
}

/**
 * THE ONE ANSWER for a form this reader may not see (owner, 23 Nov 2026). An open revision of a form they can see
 * may be waiting for HR, sent by someone else; "Edit as new draft" and the chat used to hand that revision back, or
 * say why it could not be opened. They now get this, which names nobody and nothing about HR.
 */
export class FormNotEditableNowError extends Error {
  readonly code = "FORM_NOT_EDITABLE_NOW";
  constructor() {
    super("This form can't be edited right now.");
    this.name = "FormNotEditableNowError";
  }
}
