import "server-only";

import { googleReviewsCloseBufferEnabled } from "@/lib/config/chat-quality-flags";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  CLOSE_BUFFER_DAYS_ENV,
  closeBufferDays,
  closingMonthOf,
  closingSyncCovered,
  monthClosesAt,
  previousMonthKey,
  type CloseBuffer,
  type ClosingMonth,
  type CloseSyncRun,
} from "./close-buffer";

/** The closing month, and the listings its closing sync has still to read (empty inside the buffer and once final). */
export interface ClosingSyncStatus {
  days: number;
  closing: ClosingMonth | null;
  missing: string[];
}

/**
 * Reads the live Business Profile runs that started at or after the closing instant and the confirmed, active
 * listings, only once the instant has passed. No migration: the run ledger's counts-only summary already says, per
 * listing, whether a read was complete. A failed read leaves the month closing (never final on a guess) and is logged.
 */
export async function loadClosingSyncStatus(today: string, now: Date = new Date()): Promise<ClosingSyncStatus> {
  const days = closeBufferDays(process.env[CLOSE_BUFFER_DAYS_ENV]);
  const closesAt = monthClosesAt(previousMonthKey(today.slice(0, 7)), days);
  if (now.getTime() < Date.parse(closesAt)) {
    return { days, closing: closingMonthOf({ today, now: now.getTime(), days, covered: () => false }), missing: [] };
  }
  let missing: string[] = [];
  let covered = false;
  try {
    const { runs, listings } = await readClosingRuns(closesAt);
    ({ covered, missing } = closingSyncCovered(closesAt, runs, listings));
  } catch (error) {
    console.warn(JSON.stringify({ event: "reviews.close_buffer_unread", error: error instanceof Error ? error.message : String(error) }));
  }
  return { days, closing: closingMonthOf({ today, now: now.getTime(), days, covered: () => covered }), missing };
}

/** The page's, the chat block's and read_reviews' read: undefined with GOOGLE_REVIEWS_CLOSE_BUFFER_ENABLED off. */
export async function readCloseBuffer(today: string, now: Date = new Date()): Promise<CloseBuffer | undefined> {
  if (!googleReviewsCloseBufferEnabled()) return undefined;
  const { days, closing } = await loadClosingSyncStatus(today, now);
  return { days, closing };
}

async function readClosingRuns(closesAt: string): Promise<{ runs: CloseSyncRun[]; listings: string[] }> {
  const db = getSupabaseAdmin();
  const [runs, listings] = await Promise.all([
    db
      .from("google_review_gbp_sync_runs")
      .select("started_at,mode,summary")
      .eq("mode", "live")
      .gte("started_at", closesAt)
      /*
       * The newest 500: coverage is put together from any runs since the instant, so the latest ones are what can
       * still complete it. Oldest-first stopped seeing new runs about 21 days in (Codex review, 21 Dec 2026).
       */
      .order("started_at", { ascending: false })
      .limit(500),
    db
      .from("google_review_locations")
      .select("store_code,gbp_account_name,gbp_location_name")
      .eq("gbp_mapping_status", "confirmed")
      .eq("is_active", true),
  ]);
  if (runs.error) throw new Error(`close buffer runs: ${runs.error.code ?? "error"}`);
  if (listings.error) throw new Error(`close buffer listings: ${listings.error.code ?? "error"}`);
  return {
    runs: ((runs.data ?? []) as { started_at: string; mode: string; summary: unknown }[]).map((row) => ({
      startedAt: row.started_at,
      mode: row.mode,
      locations: summaryLocations(row.summary),
    })),
    /* The listings the sync itself reads (`readConfirmedMappings`). */
    listings: ((listings.data ?? []) as { store_code: string; gbp_account_name: string | null; gbp_location_name: string | null }[])
      .filter((row) => row.gbp_account_name && row.gbp_location_name)
      .map((row) => row.store_code),
  };
}

function summaryLocations(summary: unknown): CloseSyncRun["locations"] {
  const locations = (summary as { locations?: unknown } | null)?.locations;
  if (!Array.isArray(locations)) return [];
  return locations.flatMap((entry) => {
    const location = entry as { storeCode?: unknown; status?: unknown; complete?: unknown; removedFromGoogle?: { refused?: unknown } | null };
    const refused = location.removedFromGoogle?.refused;
    return typeof location.storeCode === "string"
      ? [{ storeCode: location.storeCode, status: String(location.status), complete: location.complete === true, removalsRefused: typeof refused === "string" && refused.length > 0 }]
      : [];
  });
}
