import type { OpsAlertEvent } from "@/lib/ops/alerts";

import type { RunOutcome } from "./engine";

/**
 * ============================================================================
 * WHEN THE SCHEDULED KNOWLEDGE SYNC TELLS THE OWNER (owner, 29 Nov 2026)
 * ============================================================================
 *
 * Audit, 28 Nov 2026: for ten days every daily run reported "Woven's handbook / procedure / file library / knowledge
 * element / course list could not be read this time, so those items were left as they were", and still ended
 * `succeeded_with_warnings`, so nothing alerted. New or changed items of those types never reached the chat's answers.
 *
 * Now a scheduled run that could not read a content type's list, or that failed, is an ops alert
 * (`src/lib/ops/alerts.ts`): a log line always, and a bell for OPS_ALERT_EMAILS only. The detail names the content
 * types (sorted), so the same failure on the next day's run is the same alert and rings at most once a day.
 */
export const KNOWLEDGE_SYNC_HREF = "/admin/integrations/woven-knowledge";
const LISTING_FAILED = "listing_failed_";

export function knowledgeRunAlert(outcome: RunOutcome | { status: string }): OpsAlertEvent | null {
  if (outcome.status === "failed" && "errorCode" in outcome) {
    return {
      kind: "woven_knowledge_sync_failed",
      title: "Woven knowledge sync: the scheduled run failed",
      detail: `The scheduled Woven knowledge sync failed (${outcome.errorCode ?? "unknown"}). Nothing new or changed in Woven reached the chat's answers.`,
      href: KNOWLEDGE_SYNC_HREF,
    };
  }
  if (!("report" in outcome)) return null;
  const unread = [
    ...new Set(outcome.report.attention.filter((a) => a.code.startsWith(LISTING_FAILED)).map((a) => a.code.slice(LISTING_FAILED.length))),
  ].sort();
  if (unread.length === 0) return null;
  return {
    kind: "woven_knowledge_sync_lists_unread",
    title: "Woven knowledge sync: some content could not be read",
    detail:
      `The scheduled Woven knowledge sync could not read Woven's list of: ${unread.join(", ")}. ` +
      "Those items were left as they were, so anything new or changed of those types is not in the chat's answers.",
    href: KNOWLEDGE_SYNC_HREF,
  };
}
