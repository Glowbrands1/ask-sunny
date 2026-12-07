import { aiTrainingEditorEmails } from "./editors";
import type { NewNotification } from "@/lib/notifications/types";

/**
 * WHO HEARS ABOUT A TRAINING SUBMISSION (Pau, 20 Nov 2026: "when someone
 * submits their work, create a bell and notify Tamsin in app").
 *
 * The people are the server variable `AI_TRAINING_NOTIFY_EMAILS` (comma or
 * semicolon separated), set per deployment, like `AI_TRAINING_EDITOR_EMAILS`:
 * this repository is public, so real addresses are not written here. Unset
 * means nobody is notified. The notification links to Manage AI Training's
 * Submissions tab, which only editors can open, so each person on this list
 * should be on the editor list too.
 */
export function aiTrainingNotifyEmails(raw: string | undefined = process.env.AI_TRAINING_NOTIFY_EMAILS): string[] {
  return [...new Set(aiTrainingEditorEmails(raw))];
}

export const SUBMISSIONS_TO_REVIEW_HREF = "/ai-training/manage?tab=submissions";

/** One notification per person on the list — not to the person who submitted. */
export function submissionNotifications(input: {
  recipients: string[];
  submitterName: string;
  submitterEmail: string;
  lessonTitle: string;
}): NewNotification[] {
  const self = input.submitterEmail.trim().toLowerCase();
  const who = input.submitterName.trim() || input.submitterEmail;
  return input.recipients
    .filter((email) => email !== self)
    .map((recipientEmail) => ({
      recipientEmail,
      kind: "ai_training_submission",
      title: `${who} submitted their work`,
      body: input.lessonTitle,
      href: SUBMISSIONS_TO_REVIEW_HREF,
    }));
}

/**
 * THE BELL WHEN WORK IS SUBMITTED AND REVIEWED (a Regional Director of Operations, 1 Dec 2026: "Can you add something to
 * the ai training page, where they can see a notification when I "approve" their assignment?"; Pau, the same day: "have a
 * notification in their notif bar that they have submitted their work and that [the Regional Director] approved it, same
 * goes with [the Regional Director] (and me)").
 *
 * - The person who submits is told it was submitted, and later that it was approved or that changes were asked for,
 *   with a link to the lesson, where the status and the feedback show.
 * - The reviewers on AI_TRAINING_NOTIFY_EMAILS are told someone submitted (submissionNotifications above), that someone
 *   sent changed work back, and, when another reviewer approves or asks for changes, who did it, so two reviewers never
 *   review the same work twice without knowing.
 */
export const SUBMITTED_KIND = "ai_training_submitted";
export const REVIEWED_KIND = "ai_training_reviewed";
export const REVIEW_DONE_KIND = "ai_training_review_done";
export const RESUBMITTED_KIND = "ai_training_resubmission";

const lower = (email: string) => email.trim().toLowerCase();
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** "Your work was submitted" for the person who submitted it. */
export function submittedConfirmation(input: { submitterEmail: string; lessonTitle: string; lessonHref: string | null }): NewNotification {
  return {
    recipientEmail: lower(input.submitterEmail),
    kind: SUBMITTED_KIND,
    title: "Your work was submitted",
    body: `${input.lessonTitle} · waiting for review`,
    href: input.lessonHref ?? "/ai-training",
  };
}

/** Changed work sent back to review: the reviewers hear of it, as of a new submission. */
export function resubmissionNotifications(input: {
  recipients: string[];
  submitterName: string;
  submitterEmail: string;
  lessonTitle: string;
}): NewNotification[] {
  const self = lower(input.submitterEmail);
  const who = input.submitterName.trim() || input.submitterEmail;
  return [...new Set(input.recipients.map(lower))]
    .filter((email) => email !== self)
    .map((recipientEmail) => ({ recipientEmail, kind: RESUBMITTED_KIND, title: `${who} updated their work`, body: input.lessonTitle, href: SUBMISSIONS_TO_REVIEW_HREF }));
}

/**
 * A review: the person who submitted is told the outcome; the other reviewers are told who reviewed it. Nothing when
 * the status did not change (feedback edited on work already approved) or when work is put back to waiting.
 */
export function reviewNotifications(input: {
  status: "pending" | "approved" | "changes_requested";
  previousStatus: "pending" | "approved" | "changes_requested";
  reviewerName: string;
  reviewerEmail: string;
  submitterName: string;
  submitterEmail: string;
  lessonTitle: string;
  lessonHref: string | null;
  recipients: string[];
}): NewNotification[] {
  if (input.status === "pending" || input.status === input.previousStatus) return [];
  const approved = input.status === "approved";
  const reviewer = input.reviewerName.trim() || input.reviewerEmail;
  const submitter = input.submitterName.trim() || input.submitterEmail;
  const submitterEmail = lower(input.submitterEmail);
  const reviewerEmail = lower(input.reviewerEmail);
  const out: NewNotification[] = [];
  if (submitterEmail.includes("@") && submitterEmail !== reviewerEmail) {
    out.push({
      recipientEmail: submitterEmail,
      kind: REVIEWED_KIND,
      title: approved ? "Your work was approved" : "Changes requested on your work",
      body: approved ? `${input.lessonTitle} · approved by ${reviewer}` : `${input.lessonTitle} · ${reviewer} left feedback: open the lesson to see it`,
      href: input.lessonHref ?? "/ai-training",
    });
  }
  for (const recipientEmail of new Set(input.recipients.map(lower))) {
    if (recipientEmail === reviewerEmail || recipientEmail === submitterEmail) continue;
    out.push({
      recipientEmail,
      kind: REVIEW_DONE_KIND,
      title: approved ? `${firstName(reviewer)} approved ${submitter}'s work` : `${firstName(reviewer)} asked ${submitter} for changes`,
      body: input.lessonTitle,
      href: SUBMISSIONS_TO_REVIEW_HREF,
    });
  }
  return out;
}
