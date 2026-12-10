import "server-only";

import { googleReviewsClosedMonthChangesEnabled } from "@/lib/config/chat-quality-flags";

import type { RemovedCountedRow } from "./closed-month-changes";
import { loadRemovedAfterCloseRows } from "./queries";

/**
 * The removed reviews `monthlyProgress` needs for `removedAfterClose`, for the page, the chat block and the loop's
 * read_reviews alike. Undefined with GOOGLE_REVIEWS_CLOSED_MONTH_CHANGES_ENABLED off (nothing is read), and when the
 * read fails: the month figures then stand as before, without the note, and the failure is logged.
 */
export async function readClosedMonthChanges(today: string): Promise<{ removed: RemovedCountedRow[] } | undefined> {
  if (!googleReviewsClosedMonthChangesEnabled()) return undefined;
  try {
    return { removed: await loadRemovedAfterCloseRows(today) };
  } catch (error) {
    console.warn(JSON.stringify({ event: "reviews.closed_month_changes_unread", error: error instanceof Error ? error.message : String(error) }));
    return undefined;
  }
}
