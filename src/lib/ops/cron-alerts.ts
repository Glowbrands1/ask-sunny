import type { OpsAlertEvent } from "./alerts";

/**
 * ============================================================================
 * THE SCHEDULED JOBS THAT USED TO FAIL WITH NOBODY TOLD (audit, 29 Nov 2026)
 * ============================================================================
 *
 * Owner, 29 Nov 2026: "make sure we see problem first before manager see it". The ops alert (`./alerts.ts`) covered
 * the Woven knowledge sync, the Woven access apply step and the HR-approval reminders. Every other scheduled job in
 * `vercel.json` could fail, or half-fail, and answer 200 (or a status code nobody reads), so a manager was the first
 * to notice: stale Google reviews, no follow-up bell, a new hire never invited, a Woven directory that stopped
 * updating (and with it, a terminated employee who keeps their sign-in).
 *
 * Each function here reads one job's outcome and returns the ops alerts it calls for, or none. They are pure, so the
 * cron routes stay thin and each rule has its own test (`cron-alerts.test.ts`). The details are CODES AND COUNTS ONLY,
 * never a name, an email or a review, and a repeat of the same failure has the same detail, so `notifyOps` rings the
 * owner at most once a day for it.
 */

// ---- Google reviews: Apify (daily) and the Business Profile API (daily) --------------------------------------------

export const GOOGLE_REVIEWS_HREF = "/admin/integrations/google-reviews";

/** The scheduled tick could not start the day's Apify run. Already running, switched off or outside its hour: none. */
export function apifyStartAlert(result: { status: string }): OpsAlertEvent | null {
  if (result.status !== "over_budget" && result.status !== "not_configured") return null;
  return {
    kind: "google_reviews_apify_not_started",
    title: "Google reviews: today's review sync did not start",
    detail: `The scheduled Google review sync (Apify) did not start (${result.status}). No salon's reviews are refreshed until it runs.`,
    href: GOOGLE_REVIEWS_HREF,
  };
}

/** Runs whose finished-run callback never came, settled by the next tick: the reviews they read were never filed. */
export function apifyStaleRunsAlert(reconciled: { settled: number }): OpsAlertEvent | null {
  if (reconciled.settled <= 0) return null;
  return {
    kind: "google_reviews_apify_callback_missed",
    title: "Google reviews: a review sync never reported back",
    detail: `${reconciled.settled} Google review sync run(s) (Apify) never reported that they finished and were closed as stale. Their reviews were not filed.`,
    href: GOOGLE_REVIEWS_HREF,
  };
}

/** Apify reported a finished run that failed or left salons out. */
export function apifyCompletionAlert(result: { status: string; missingStoreCodes: string[] }): OpsAlertEvent | null {
  if (result.status === "failed") {
    return {
      kind: "google_reviews_apify_failed",
      title: "Google reviews: the review sync failed",
      detail: "A Google review sync run (Apify) finished as failed. No salon's reviews were refreshed by it.",
      href: GOOGLE_REVIEWS_HREF,
    };
  }
  if (result.status !== "partial" && result.missingStoreCodes.length === 0) return null;
  return {
    kind: "google_reviews_apify_partial",
    title: "Google reviews: some salons were not refreshed",
    detail: `A Google review sync run (Apify) returned nothing for ${result.missingStoreCodes.length} salon(s): ${[...result.missingStoreCodes].sort().join(", ") || "unknown"}. Their reviews on screen and in the chat may be out of date.`,
    href: GOOGLE_REVIEWS_HREF,
  };
}

/** The Business Profile sync ended failed or partial, or a salon's read failed. */
export function gbpSyncAlert(report: { status: string; locations: { storeCode: string; status: string; errorCode?: string }[] }): OpsAlertEvent | null {
  if (report.status === "disabled" || report.status === "busy") return null;
  const failed = report.locations.filter((location) => location.status === "failed");
  if (report.status === "succeeded" && failed.length === 0) return null;
  const codes = [...new Set(failed.map((location) => location.errorCode ?? "unknown"))].sort();
  return {
    kind: "google_reviews_gbp_sync_failed",
    title: "Google reviews: the Business Profile sync did not run through",
    detail: `The scheduled Business Profile review sync ended ${report.status}, with ${failed.length} salon(s) failed${codes.length ? ` (${codes.join(", ")})` : ""}.`,
    href: GOOGLE_REVIEWS_HREF,
  };
}

// ---- Woven employees (twice a day) ------------------------------------------------------------------------------

export const WOVEN_EMPLOYEES_HREF = "/admin/integrations/woven";

type StepOutcome = { status: string; code?: string; failed?: number; webhookFailed?: number };

export interface WovenEmployeeRun {
  sync: { status: string; code?: string };
  positionSync: StepOutcome;
  newHireNotices: StepOutcome;
}

/** Off codes that mean "switched off on purpose", not a failure. */
const STEP_OFF_ON_PURPOSE = new Set([undefined, "", "new_hire_invites_off"]);

function stepProblem(step: StepOutcome): string | null {
  if (step.status === "off") return STEP_OFF_ON_PURPOSE.has(step.code) ? null : (step.code ?? null);
  if (step.status === "blocked" || step.status === "failed") return step.code ?? step.status;
  if (step.status === "completed") {
    const failed = (step.failed ?? 0) + (step.webhookFailed ?? 0);
    return failed > 0 ? `${failed}_failed` : null;
  }
  return null;
}

export function wovenEmployeeRunAlerts(run: WovenEmployeeRun): OpsAlertEvent[] {
  const { sync } = run;
  if (sync.status === "rejected" || sync.status === "failed" || sync.status === "not_configured" || sync.status === "writes_disabled") {
    return [
      {
        kind: "woven_directory_sync_failed",
        title: "Woven employees: the scheduled directory sync did not run through",
        detail:
          `The scheduled Woven directory sync ended ${sync.status} (${sync.code ?? "no code"}). ` +
          "Nothing after it ran: terminated sign-ins, position changes and hire notices wait for the next good run.",
        href: WOVEN_EMPLOYEES_HREF,
      },
    ];
  }
  if (sync.status !== "succeeded") return [];
  const steps: [string, StepOutcome][] = [
    ["position_sync", run.positionSync],
    ["new_hire_notices", run.newHireNotices],
  ];
  const problems = steps.map(([name, step]) => [name, stepProblem(step)] as const).filter(([, problem]) => problem);
  if (problems.length === 0) return [];
  return [
    {
      kind: "woven_employee_steps_failed",
      title: "Woven employees: a step after the directory sync failed",
      detail: `The directory sync succeeded, but: ${problems.map(([name, problem]) => `${name} ${problem}`).join("; ")}.`,
      href: WOVEN_EMPLOYEES_HREF,
    },
  ];
}

// ---- New-hire invitations (hourly) ------------------------------------------------------------------------------

export function newHireInvitesAlert(outcome: StepOutcome & { stoppedBy?: string | null }): OpsAlertEvent | null {
  const problem = stepProblem(outcome);
  if (!problem) return null;
  return {
    kind: "new_hire_invites_stalled",
    title: "New-hire invitations: the scheduled run did not invite everyone",
    detail: `The scheduled new-hire invitation run ended ${outcome.status} (${problem}). New hires it did not reach have no sign-in yet.`,
    href: WOVEN_EMPLOYEES_HREF,
  };
}

// ---- Corrective Action follow-up notices (daily) ----------------------------------------------------------------

export interface FollowUpRun {
  due: number;
  overdue: number;
  noRecipient: number;
  /** Forms whose recipients could not be read (`follow_up_notices.recipient_read_failed`). */
  readFailed?: number;
}

export function followUpNoticesAlert(outcome: FollowUpRun): OpsAlertEvent | null {
  const parts = [
    (outcome.readFailed ?? 0) > 0 ? `${outcome.readFailed} whose manager could not be read` : null,
    outcome.noRecipient > 0 ? `${outcome.noRecipient} with no one to tell` : null,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return {
    kind: "form_follow_up_notices_missed",
    title: "Follow-up notices: some managers were not reminded",
    detail: `Today's Corrective Action follow-up run could not ring every manager: ${parts.join(", ")}.`,
    href: "/forms/monitoring",
  };
}

// ---- Any scheduled job that threw --------------------------------------------------------------------------------

/** A cron route's own code threw: the job is named, the error by its class name only (a message may carry data). */
export function cronThrewAlert(job: string, error: unknown): OpsAlertEvent {
  const name = error instanceof Error ? error.name || "Error" : typeof error;
  return {
    kind: "cron_job_threw",
    title: "A scheduled job stopped with an error",
    detail: `The scheduled job ${job} stopped with an unhandled ${name}. It answered 500 and did nothing more this run.`,
    href: null,
  };
}
