import "server-only";

import { createNotifications } from "@/lib/notifications/repository";
import { notifyOps } from "@/lib/ops/alerts";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import type { FormsActor } from "./access";
import { HR_PENDING_TAB_HREF, HR_REMINDER_KIND } from "./hr-approval-bells";
import { listHrApprovers } from "./hr-approval-approvers";
import { readHrQueueSummary } from "./hr-approval";
import { hrApprovalEnabled, reminderDueAt } from "./hr-approval-rules";

/**
 * The reminder's second line. It is about HR APPROVALS, and says so (QA, 24 Nov 2026: the bell's "None is overdue
 * yet." read as "no follow-ups are overdue" while the Overview said 19 follow-ups were): an HR approval is overdue
 * once it has waited more than one business day, which is not a follow-up date.
 */
export function hrReminderBody(overdue: number): string {
  return overdue > 0
    ? `${overdue} ${overdue === 1 ? "has" : "have"} waited more than a business day for HR approval.`
    : "No HR approval is overdue yet.";
}

export type ReminderOutcome =
  | { status: "disabled" }
  | { status: "not_due"; localDate: string }
  | { status: "sent"; localDate: string; reminded: number; alreadySent: number; nothingPending: number; failed: 0 }
  /*
   * Owner, 29 Nov 2026: a reminder that did not go out is a failure, not "sent". `failures` counts each by its code
   * (approvers_unreadable, queue_unreadable, sent_unreadable, bell_not_saved, send_not_recorded); counts only.
   */
  | {
      status: "failed";
      localDate: string;
      reminded: number;
      alreadySent: number;
      nothingPending: number;
      failed: number;
      failures: Record<string, number>;
    };

/**
 * THE 6 AM REMINDER (owner, 23 Nov 2026: "keep sending reminders to her CT only
 * during weekdays 6AM"). One bell per approver per weekday at 6 o'clock Central,
 * with how many forms wait for them and how many are overdue. Nothing waiting,
 * no bell.
 *
 * SENT ONCE A DAY, WHATEVER RUNS. The cron fires at 11:05 and 12:05 UTC so one
 * of the two is 6 AM Central in either season (`reminderDueAt`), and a retry or
 * a second run the same morning finds its `(approver, local date)` row already
 * in `form_hr_reminder_sends` and sends nothing.
 *
 * NEVER LOST SILENTLY (owner, 29 Nov 2026). The send is recorded only AFTER the
 * bell is saved, and the bell's error is checked, so a bell that could not be
 * saved is tried again by the next run that morning instead of being counted as
 * sent. A read that failed (the approvers, an approver's queue, the sends) is a
 * failure, never "nothing pending". Any failure makes the run `failed` (the cron
 * answers 500) and tells the owner (`notifyOps`: a log line, and OPS_ALERT_EMAILS'
 * bell only, once a day).
 */
export async function runHrReminders(now: Date = new Date()): Promise<ReminderOutcome> {
  if (!hrApprovalEnabled()) return { status: "disabled" };
  const { due, localDate } = reminderDueAt(now);
  if (!due) return { status: "not_due", localDate };

  let reminded = 0;
  let alreadySent = 0;
  let nothingPending = 0;
  const failures: Record<string, number> = {};
  const fail = (code: string) => (failures[code] = (failures[code] ?? 0) + 1);

  let approvers: Awaited<ReturnType<typeof listHrApprovers>> = [];
  try {
    approvers = await listHrApprovers();
  } catch {
    fail("approvers_unreadable");
  }
  const sends = () => getSupabaseAdmin().from("form_hr_reminder_sends");
  for (const approver of approvers) {
    const actor: FormsActor = { id: approver.id, role: null, verified: true, scope: null, visibility: null, hrApprover: true };
    let summary: Awaited<ReturnType<typeof readHrQueueSummary>>;
    try {
      summary = await readHrQueueSummary(actor, now);
    } catch {
      fail("queue_unreadable");
      continue;
    }
    if (!summary || summary.pending === 0) {
      nothingPending += 1;
      continue;
    }
    const earlier = await sends().select("approver_id").eq("approver_id", approver.id).eq("local_date", localDate).limit(1);
    if (earlier.error) {
      fail("sent_unreadable");
      continue;
    }
    if ((earlier.data ?? []).length > 0) {
      alreadySent += 1;
      continue;
    }
    try {
      await createNotifications([
        {
          recipientEmail: approver.email,
          kind: HR_REMINDER_KIND,
          title: `${summary.pending} form${summary.pending === 1 ? " is" : "s are"} waiting for your approval`,
          body: hrReminderBody(summary.overdue),
          href: HR_PENDING_TAB_HREF,
        },
      ]);
    } catch {
      fail("bell_not_saved");
      continue;
    }
    reminded += 1;
    const { error } = await sends().upsert(
      { approver_id: approver.id, local_date: localDate, pending_count: summary.pending },
      { onConflict: "approver_id,local_date", ignoreDuplicates: true },
    );
    // The bell went out; only the record is missing, so a re-run this morning may ring it once more.
    if (error) fail("send_not_recorded");
  }

  const failed = Object.values(failures).reduce((sum, n) => sum + n, 0);
  if (failed === 0) return { status: "sent", localDate, reminded, alreadySent, nothingPending, failed: 0 };
  await notifyOps(
    {
      kind: "hr_approval_reminder_failed",
      title: "HR approval reminder: not every approver was reminded",
      detail: `The 6 AM HR approval reminder of ${localDate} had failures: ${Object.entries(failures)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([code, n]) => `${code} x${n}`)
        .join(", ")}.`,
      href: HR_PENDING_TAB_HREF,
    },
    now,
  );
  return { status: "failed", localDate, reminded, alreadySent, nothingPending, failed, failures };
}
