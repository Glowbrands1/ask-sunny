import { revalidatePath } from "next/cache";

import { aiTrainingEditorEmails } from "@/lib/ai-training/editors";
import { openAttachment } from "@/lib/ai-training/files.server";
import { aiTrainingNotifyEmails, reviewNotifications } from "@/lib/ai-training/notify";
import { createNotifications } from "@/lib/notifications/repository";
import { listSubmittersSince } from "@/lib/ai-training/assignments-repository";
import { getSubmissionFiles, listSubmissionsForReview, reviewSubmission } from "@/lib/ai-training/repository";
import { handleReviewBridge, reviewBridgeKey, thisAppBaseUrl } from "@/lib/ai-training/review-bridge";

/**
 * THE LEADERSHIP HUB REVIEWS THIS APP'S AI TRAINING SUBMISSIONS.
 *
 * A reviewer, 7 Dec 2026: "when AI submissions happen on bubbles or sunny, its
 * not showing on my leadership hub. can you ensure these are all connected?"
 *
 * Machine-to-machine: no cookie, so the middleware (which skips `/api`) does
 * not guard it. `handleReviewBridge` does: the shared AI_TRAINING_REVIEW_KEY,
 * then the reviewer named in the request must be on THIS app's AI Training
 * editor list. With the key unset it answers 404 as if it did not exist.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const result = await handleReviewBridge(request, {
    key: reviewBridgeKey(),
    editors: aiTrainingEditorEmails(),
    baseUrl: thisAppBaseUrl(),
    list: listSubmissionsForReview,
    review: async (id, status, feedback, reviewerName, reviewerEmail) => {
      const before = await reviewSubmission(id, status, feedback, reviewerName);
      if (!before) return false;
      // The same bells and refresh as a review saved on Manage AI Training here: the author hears the outcome, the
      // other reviewers hear who reviewed it. A failed bell is logged, never a failed review.
      try {
        await createNotifications(
          reviewNotifications({
            status,
            previousStatus: before.status,
            reviewerName,
            reviewerEmail,
            submitterName: before.userName,
            submitterEmail: before.userEmail,
            lessonTitle: before.lessonTitle ?? "AI Training",
            lessonHref: before.lessonHref,
            recipients: aiTrainingNotifyEmails(),
          }),
        );
      } catch (error) {
        console.error("[ai-training] the review from the Leadership Hub saved, but its notification was not:", error);
      }
      revalidatePath("/ai-training", "layout");
      return true;
    },
    filesOf: async (id) => (await getSubmissionFiles(id))?.files ?? null,
    open: openAttachment,
    submitters: listSubmittersSince,
  });
  return Response.json(result.body, { status: result.status });
}
