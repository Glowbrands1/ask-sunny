import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * ============================================================================
 * A REVIEW GOOGLE REMOVED IS MARKED, AND LEFT OUT OF EVERY COUNT (owner, 29 Nov 2026)
 * ============================================================================
 *
 * "The 30 deleted review should be taken out of Sunny's count so the numbers match Google." On 20 Nov about thirty
 * 5-star reviews arrived in bursts and Google removed them within days; we had filed them and never took them out.
 * The same mechanism as Ask Bubbles' `removed_at`: `google_reviews.removed_from_google_at` (migration
 * 20261129002000), which every count and list leaves out. Nothing is deleted; a review Google shows again is restored.
 *
 * WHICH HELD REVIEWS A RUN CAN JUDGE. A daily (incremental) run asks Apify for each salon's reviews published after
 * `since`, at most `limit` each. For a salon, the run covered:
 *   - everything after `since`, when it returned fewer than `limit` reviews (Apify gave it all of them);
 *   - only what is after its OLDEST returned review, when it hit `limit` (older ones may simply not have fitted);
 *   - everything, for a run with no `since` that returned fewer than `limit`;
 *   - nothing, for a run with no `since` that returned nothing for the salon (we cannot tell an empty listing from
 *     a failed read).
 * A held review published inside what the run covered, and not returned by it, is one Google no longer shows.
 *
 * A SAFETY CAP. A run that would mark more than MAX_REMOVED_PER_RUN reviews marks none: a wholesale "removal" is
 * far more likely a bad run than Google deleting that many reviews, and the caller reports it instead.
 */
export const MAX_REMOVED_PER_RUN = 40;

export interface HeldReview {
  externalReviewId: string;
  storeCode: string;
  /** Google's publication time (absolute date, else the estimate from its relative date). */
  publishedAt: string | null;
  removed: boolean;
}

export interface ReturnedReview {
  externalReviewId: string;
  storeCode: string;
  publishedAt: string | null;
}

export interface RemovalPlan {
  remove: string[];
  restore: string[];
  /** Set when the cap stopped the marking: how many the run would have marked. */
  refused: number | null;
  /** Per salon, how many were marked (store code → count), for the run's problems list. */
  removedByStore: Record<string, number>;
}

function at(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? null : parsed;
}

export function removalPlan(input: {
  held: readonly HeldReview[];
  returned: readonly ReturnedReview[];
  storeCodes: readonly string[];
  since: string | null;
  limitPerLocation: number | null;
}): RemovalPlan {
  const returnedIds = new Set(input.returned.map((review) => review.externalReviewId));
  const since = at(input.since);
  const remove: string[] = [];
  const removedByStore: Record<string, number> = {};

  for (const storeCode of input.storeCodes) {
    const back = input.returned.filter((review) => review.storeCode === storeCode);
    const hitLimit = input.limitPerLocation !== null && back.length >= input.limitPerLocation;
    let from: number | null;
    if (hitLimit) {
      const times = back.map((review) => at(review.publishedAt)).filter((t): t is number => t !== null);
      if (times.length === 0) continue;
      from = Math.min(...times);
    } else if (since !== null) {
      from = since;
    } else if (back.length > 0) {
      from = Number.NEGATIVE_INFINITY;
    } else {
      continue;
    }
    for (const review of input.held) {
      if (review.storeCode !== storeCode || review.removed || returnedIds.has(review.externalReviewId)) continue;
      const published = at(review.publishedAt);
      if (published === null || published <= from) continue;
      remove.push(review.externalReviewId);
      removedByStore[storeCode] = (removedByStore[storeCode] ?? 0) + 1;
    }
  }

  const restore = input.held.filter((review) => review.removed && returnedIds.has(review.externalReviewId)).map((review) => review.externalReviewId);
  if (remove.length > MAX_REMOVED_PER_RUN) return { remove: [], restore, refused: remove.length, removedByStore: {} };
  return { remove, restore, refused: null, removedByStore };
}

/** The held reviews of these salons, with what removal needs. Throws on a failed read. */
export async function readHeldReviews(storeCodes: readonly string[]): Promise<HeldReview[]> {
  const supabase = getSupabaseAdmin();
  const out: HeldReview[] = [];
  for (const storeCode of storeCodes) {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from("google_reviews")
        .select("external_review_id, google_absolute_date, google_estimated_at, removed_from_google_at")
        .eq("store_code", storeCode)
        .order("id", { ascending: true })
        .range(from, from + 999);
      if (error) throw new Error(`the held reviews could not be read (${error.code ?? "error"})`);
      const rows = (data ?? []) as { external_review_id: string; google_absolute_date: string | null; google_estimated_at: string | null; removed_from_google_at: string | null }[];
      for (const row of rows) {
        out.push({
          externalReviewId: row.external_review_id,
          storeCode,
          publishedAt: row.google_absolute_date ?? row.google_estimated_at,
          removed: row.removed_from_google_at !== null,
        });
      }
      if (rows.length < 1000) break;
    }
  }
  return out;
}

/** Marks and restores. Throws on a failed write. */
export async function applyRemovalPlan(plan: RemovalPlan, now: Date = new Date()): Promise<void> {
  const supabase = getSupabaseAdmin();
  for (let i = 0; i < plan.remove.length; i += 100) {
    const { error } = await supabase
      .from("google_reviews")
      .update({ removed_from_google_at: now.toISOString() })
      .in("external_review_id", plan.remove.slice(i, i + 100))
      .is("removed_from_google_at", null);
    if (error) throw new Error(`reviews gone from Google could not be marked (${error.code ?? "error"})`);
  }
  for (let i = 0; i < plan.restore.length; i += 100) {
    const { error } = await supabase
      .from("google_reviews")
      .update({ removed_from_google_at: null })
      .in("external_review_id", plan.restore.slice(i, i + 100));
    if (error) throw new Error(`reviews back on Google could not be restored (${error.code ?? "error"})`);
  }
}
