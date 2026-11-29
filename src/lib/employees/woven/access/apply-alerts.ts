import type { OpsAlertEvent } from "@/lib/ops/alerts";

import type { ApplyOutcome } from "./apply";

/**
 * ============================================================================
 * WHEN THE WOVEN ACCESS APPLY RUN TELLS THE OWNER (owner, 29 Nov 2026)
 * ============================================================================
 *
 * The apply run disables the sign-in of anybody Woven marks Terminated. When it cannot, nobody noticed: an aborted run
 * (a tripped safety guard, e.g. more than three terminations in a day), a disable or record step that failed (e.g.
 * `revocation_not_recorded`), or a run record that could not be closed returned codes in the cron's JSON and nothing
 * else. Each of these is now an ops alert (`src/lib/ops/alerts.ts`): a log line always, and a bell for OPS_ALERT_EMAILS
 * only, at most once a day for the same detail.
 *
 * Codes and counts only: never a name or an email. The detail is stable for the same failure, so the 24-hour
 * de-duplication holds across the twice-daily runs.
 */
export const ACCESS_HREF = "/admin/integrations/woven/preview";

const counted = (failures: Record<string, number>) =>
  Object.entries(failures)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, n]) => `${code} x${n}`)
    .join(", ");

const NOT_CLOSED = "The run record could not be closed, so the next run may answer busy for up to 30 minutes.";

export function applyOutcomeAlert(outcome: ApplyOutcome): OpsAlertEvent | null {
  switch (outcome.status) {
    case "off":
    case "busy":
      return null;
    case "aborted":
      return {
        kind: "woven_access_apply_aborted",
        title: "Woven access: the apply run was stopped by a safety guard",
        detail:
          `The Woven access apply run applied nothing: guard ${[...outcome.guardCodes].sort().join(", ")}. ` +
          "No terminated person's sign-in was turned off by it." +
          (outcome.closeFailed ? ` ${NOT_CLOSED}` : ""),
        href: ACCESS_HREF,
      };
    case "failed":
      return {
        kind: "woven_access_apply_failed",
        title: "Woven access: the apply run failed",
        detail:
          `The Woven access apply run failed (${outcome.code}).` +
          (outcome.failures && Object.keys(outcome.failures).length > 0 ? ` Steps that failed before it stopped: ${counted(outcome.failures)}.` : ""),
        href: ACCESS_HREF,
      };
    case "completed": {
      const failures = outcome.failures ?? {};
      const failed = Object.keys(failures).length > 0;
      if (!failed && !outcome.closeFailed) return null;
      return {
        kind: failed ? "woven_access_apply_step_failed" : "woven_access_apply_not_closed",
        title: failed ? "Woven access: a sign-in step failed" : "Woven access: the apply run record was not closed",
        detail: [failed ? `The Woven access apply run finished, but these steps failed: ${counted(failures)}.` : "", outcome.closeFailed ? NOT_CLOSED : ""]
          .filter(Boolean)
          .join(" "),
        href: ACCESS_HREF,
      };
    }
  }
}

/** WOVEN_ACCESS_APPLY_ACTIONS (or the mode) could not be read, so the mode was silently treated as off. */
export function accessConfigAlert(problem: string | null): OpsAlertEvent | null {
  if (!problem) return null;
  return {
    kind: "woven_access_misconfigured",
    title: "Woven access: the apply mode is off because of its settings",
    detail: problem,
    href: ACCESS_HREF,
  };
}

/** Whether the cron's apply step did what it was asked: false for an abort, a failure, a failed step or an unclosed run. */
export function applyStepOk(outcome: ApplyOutcome): boolean {
  return applyOutcomeAlert(outcome) === null;
}
