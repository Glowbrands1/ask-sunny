import { NextResponse } from "next/server";

import { authorizeCronRequest } from "@/lib/api/cron-auth";
import { errorResponse } from "@/lib/api/respond";
import { SUPABASE_URL_ENV, supabaseSecretKeyConfigured } from "@/lib/config/server-env";
import { googleReviewsCloseBufferEnabled } from "@/lib/config/chat-quality-flags";
import { closingSyncScope } from "@/lib/reviews/close-buffer";
import { loadClosingSyncStatus } from "@/lib/reviews/close-buffer-read";
import { cronScope, liveBackfillAllowed, readSyncMode } from "@/lib/reviews/gbp/config";
import { googleReviewsToday } from "@/lib/reviews/timezone";
import { buildGbpRuntime } from "@/lib/reviews/gbp/runtime";
import { runGbpSync } from "@/lib/reviews/gbp/sync";
import { notifyOps } from "@/lib/ops/alerts";
import { cronThrewAlert, gbpSyncAlert } from "@/lib/ops/cron-alerts";

/**
 * GET /api/reviews/gbp/cron — the scheduled reconciliation fallback.
 *
 * Pub/Sub is the fast path for new and edited reviews; this is the safety net
 * for the notification that never arrived. It reads the newest pages for every
 * CONFIRMED listing and reconciles, so a missed message costs one day, not a
 * review. Once a day it reads every page instead (see FULL_READ_UTC_HOUR).
 *
 * INERT UNTIL SWITCHED ON. With `GBP_SYNC_MODE` unset or `off` it answers 200
 * `disabled` without touching Google or the database. With `dry_run` it reads
 * and reports and writes nothing; only `live` files reviews. Its daily full read
 * runs only with GBP_ALLOW_LIVE_BACKFILL, and it has no Apify dependency.
 *
 * AUTH: `CRON_SECRET`, the same constant-time bearer check the other cron route
 * uses. A deployment without it refuses everyone, Vercel included.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function handle(request: Request) {
  const authorization = await authorizeCronRequest(request);
  if (authorization === "unconfigured") {
    return NextResponse.json({ status: "not_configured", code: "cron_secret_missing" }, { status: 503 });
  }
  if (authorization !== "ok") {
    return NextResponse.json({ status: "unauthorized" }, { status: 401 });
  }

  if (readSyncMode() === "off") {
    return NextResponse.json({ status: "disabled", reason: "GBP_SYNC_MODE is off." });
  }
  if (!process.env[SUPABASE_URL_ENV] || !supabaseSecretKeyConfigured()) {
    return NextResponse.json({ status: "not_configured", code: "supabase_missing" }, { status: 503 });
  }

  try {
    const now = new Date();
    const plan = await closingSyncPlan(now);
    const report = await runGbpSync(
      { requestedMode: "live", scope: plan.scope, trigger: "cron", ...(plan.storeCodes ? { storeCodes: plan.storeCodes } : {}) },
      await buildGbpRuntime(),
    );
    /* A failed or partial run tells the owner before a manager notices stale reviews (audit, 29 Nov 2026). */
    const alert = gbpSyncAlert(report);
    if (alert) await notifyOps(alert);
    /* Counts only: no review text and no names leave through a cron response. */
    return NextResponse.json({
      status: report.status,
      mode: report.mode,
      requests: report.requests,
      totals: report.totals,
      failed: report.locations.filter((l) => l.status !== "ok").map((l) => ({ storeCode: l.storeCode, code: l.errorCode })),
    });
  } catch (error) {
    await notifyOps(cronThrewAlert("google_reviews_gbp", error));
    return errorResponse(error, "reviews/gbp/cron");
  }
}

/**
 * GOOGLE_REVIEWS_CLOSE_BUFFER_ENABLED (`lib/reviews/close-buffer.ts`): once the month before has passed its closing
 * instant without a complete read of every listing, a run reads every page of the listings still to read, so the month
 * becomes final within the hour rather than waiting for the next day's full read. Off (or without
 * GBP_ALLOW_LIVE_BACKFILL), and in the full-read hour, the scope is `cronScope`'s, with nothing read for it.
 */
async function closingSyncPlan(now: Date): Promise<{ scope: "incremental" | "backfill"; storeCodes?: string[] }> {
  const baseScope = cronScope(now);
  const enabled = googleReviewsCloseBufferEnabled();
  const backfillAllowed = liveBackfillAllowed();
  if (!enabled || !backfillAllowed || baseScope === "backfill") return { scope: baseScope };
  const status = await loadClosingSyncStatus(googleReviewsToday(now), now);
  return closingSyncScope({ baseScope, enabled, backfillAllowed, closing: status.closing, missing: status.missing });
}

export const GET = handle;
export const POST = handle;
