import { NextResponse } from "next/server";

import { authorizeCronRequest, CRON_SECRET_ENV } from "@/lib/api/cron-auth";
import { SUPABASE_URL_ENV, supabaseSecretKeyConfigured } from "@/lib/config/server-env";
import {
  readWovenConfig,
  WOVEN_SYNC_ENABLED_ENV,
  WOVEN_SYNC_SCHEDULE_ENABLED_ENV,
} from "@/lib/employees/woven/config";
import { CRON_REQUESTER, outcomeHttpStatus, runWovenEmployeeSync } from "@/lib/employees/woven/sync";
import { implicitRedirectTarget } from "@/lib/admin/redirect-target";
import { readWovenAccessConfig } from "@/lib/employees/woven/access/config";
import { runAccessLifecycle } from "@/lib/employees/woven/access/apply-run";
import { accessConfigAlert, applyStepOk } from "@/lib/employees/woven/access/apply-alerts";
import { notifyOps } from "@/lib/ops/alerts";
import { cronThrewAlert, wovenEmployeeRunAlerts } from "@/lib/ops/cron-alerts";
import { recordAccessShadowRun } from "@/lib/employees/woven/access/shadow";
import { announceNewHires } from "@/lib/admin/new-hire-notices.server";
import { runPositionSync } from "@/lib/admin/position-sync.server";

/**
 * GET /api/employees/woven/cron — the scheduled Woven employee sync.
 *
 * ============================================================================
 * SCHEDULED TWICE A DAY — 11:17 and 23:17 UTC (`vercel.json`)
 * ============================================================================
 *
 * Enabled after the first manual dry run and the first manual stored run were
 * read and found right (docs/woven-employee-sync.md §8). Once a day suits an
 * employee directory: hires, terminations and moves are daily facts, and a
 * missed day is caught up in full by the next read. The minute is off the hour
 * and away from the other cron entry.
 *
 * It is the SAME sync as the admin screen's: `runWovenEmployeeSync`, with the
 * same read-completeness check, run lock, WOVEN_SYNC_WRITES_ENABLED switch and
 * one-transaction save. A failed or refused run records its code and leaves
 * the last good directory as it was; the next day's run tries again.
 *
 * ============================================================================
 * FIVE LOCKS, ANY ONE OF WHICH STOPS IT
 * ============================================================================
 *
 *   1. `CRON_SECRET` — Vercel's bearer credential for scheduled invocations.
 *      Absent: every call is refused, Vercel's included.
 *   2. `WOVEN_SYNC_ENABLED` — the master switch. Off: nothing reaches Woven.
 *   3. `WOVEN_SYNC_SCHEDULE_ENABLED` — the schedule's own switch. Off: manual
 *      runs from the admin route still work, and this tick starts nothing.
 *   4. `WOVEN_SYNC_WRITES_ENABLED` — enforced inside `runWovenEmployeeSync`.
 *      Off: the tick is refused (409 `writes_disabled`) before Woven or the
 *      store is touched.
 *   5. The run lock — at most one sync at a time, enforced by Postgres.
 *
 * WHAT THE DIRECTORY SYNC DOES NOT DO, even when all five are open: change
 * `app_users`, a role, a scope, a salon assignment or a login; delete anybody;
 * or write to Woven. See `src/lib/employees/woven/sync.ts`.
 *
 * AFTER A SUCCESSFUL SYNC, WOVEN_ACCESS_MODE decides one more step:
 *   off     nothing (the default);
 *   shadow  the access plan is recorded, nothing applied;
 *   apply   the ACCOUNT LIFECYCLE runs — only the capabilities named in
 *           WOVEN_ACCESS_APPLY_ACTIONS (CREATE_USER, LINK_EXISTING,
 *           DISABLE_TERMINATED) and only for WOVEN_ACCESS_APPLY_EMPLOYEE_IDS
 *           while that is set. Never a role or salon change; never a delete.
 *           See `src/lib/employees/woven/access/apply.ts`.
 *
 * THE RESPONSE carries codes and counts only — never a name or an email.
 *
 * THE APPLY STEP IS NOT HIDDEN BEHIND THE SYNC'S STATUS (owner, 29 Nov 2026). When the access mode is apply, or was
 * meant to be and its settings were refused, the response says `accessApplyOk` and, when it is false, answers 500
 * even though the directory sync succeeded, so the run shows as failed in Vercel. The owner is also told (ops alert:
 * a log line, and OPS_ALERT_EMAILS' bell only).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/*
 * A full read is paced under Woven's ~100 requests/minute. The sync stops
 * starting requests at 230 s (`DEFAULT_READ_BUDGET_MS`) so the commit has room
 * inside this limit.
 */
export const maxDuration = 300;

export async function GET(request: Request) {
  if (!process.env[SUPABASE_URL_ENV] || !supabaseSecretKeyConfigured()) {
    return NextResponse.json(
      { status: "not_configured", code: "supabase_missing", reason: "Supabase is not configured in this runtime." },
      { status: 503 },
    );
  }

  const auth = await authorizeCronRequest(request);
  if (auth === "unconfigured") {
    return NextResponse.json(
      {
        status: "not_configured",
        code: "cron_secret_missing",
        reason: `${CRON_SECRET_ENV} is not set, so the scheduled Woven sync is closed.`,
      },
      { status: 503 },
    );
  }
  if (auth === "unauthorized") {
    return NextResponse.json(
      { status: "unauthorized", code: "invalid_token", reason: "Not authorized." },
      { status: 401 },
    );
  }

  const config = readWovenConfig();
  if (!config.enabled) {
    return NextResponse.json({
      status: "disabled",
      reason: `${WOVEN_SYNC_ENABLED_ENV} is not on, so nothing reaches Woven.`,
    });
  }
  if (!config.scheduleEnabled) {
    return NextResponse.json({
      status: "schedule_disabled",
      reason: `${WOVEN_SYNC_SCHEDULE_ENABLED_ENV} is not on, so the scheduled sync starts nothing. Manual runs are unaffected.`,
    });
  }

  let outcome;
  try {
    outcome = await runWovenEmployeeSync({ requestedBy: CRON_REQUESTER, config });
  } catch (error) {
    await notifyOps(cronThrewAlert("woven_employees", error));
    throw error;
  }

  /*
   * SHADOW MODE (WOVEN_ACCESS_MODE=shadow) ONLY: after a successful directory
   * sync, record what the access sync WOULD do. It applies nothing — see
   * `access/shadow.ts`. Off (the default), this returns at once and the
   * response is exactly the sync's outcome.
   */
  const succeeded = outcome.status === "succeeded";
  const accessConfig = readWovenAccessConfig();
  const mode = accessConfig.mode;
  /* A refused WOVEN_ACCESS_MODE / WOVEN_ACCESS_APPLY_ACTIONS turns the mode off: said, not swallowed. */
  const configAlert = accessConfigAlert(accessConfig.problem);
  if (configAlert) await notifyOps(configAlert);
  const shadow = succeeded && mode === "shadow" ? await recordAccessShadowRun(CRON_REQUESTER) : ({ status: "off" } as const);
  /* Codes and counts only: the lifecycle outcome carries no name and no email. */
  const lifecycle =
    succeeded && mode === "apply" ? await runAccessLifecycle(CRON_REQUESTER, implicitRedirectTarget(request)) : ({ status: "off" } as const);
  /*
   * WOVEN_POSITION_SYNC_ENABLED: access follows Woven's position and salon within the manager tiers, and a District
   * Manager the lifecycle just created is widened to their district (src/lib/admin/position-sync.ts). Counts only.
   */
  const positionSync = succeeded ? await runPositionSync() : ({ status: "off" } as const);
  /* NEW_HIRE_NOTICES_ENABLED: hires, terminations and the email webhook (src/lib/admin/new-hire-notices.ts). Counts only. */
  const newHireNotices = succeeded ? await announceNewHires({}) : ({ status: "off" } as const);
  const accessApplyOk = !accessConfig.problem && (lifecycle.status === "off" || applyStepOk(lifecycle));
  const body = {
    ...outcome,
    ...(shadow.status === "off" ? {} : { accessShadow: shadow }),
    ...(lifecycle.status === "off" ? {} : { accessLifecycle: lifecycle }),
    ...(lifecycle.status === "off" && !accessConfig.problem ? {} : { accessApplyOk }),
    ...(accessConfig.problem ? { accessConfigProblem: accessConfig.problem } : {}),
    ...(positionSync.status === "off" && !("code" in positionSync && positionSync.code) ? {} : { positionSync }),
    ...(newHireNotices.status === "off" ? {} : { newHireNotices }),
  };
  /* The directory sync itself, and the steps after it, tell the owner when they fail (audit, 29 Nov 2026). */
  for (const alert of wovenEmployeeRunAlerts({ sync: outcome, positionSync, newHireNotices })) await notifyOps(alert);
  const syncStatus = outcomeHttpStatus(outcome);
  return NextResponse.json(body, { status: accessApplyOk || syncStatus >= 500 ? syncStatus : 500 });
}
