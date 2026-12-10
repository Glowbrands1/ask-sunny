import { googleReviewsDayStartUtc, googleReviewsToday } from "../timezone";

/**
 * ============================================================================
 * EVERY DAILY RUN RE-READS THIS MONTH AND LAST (10 Dec 2026)
 * ============================================================================
 *
 * Two District Managers said the Ask Sunny screenshot showed every salon at 10+ Google reviews for November; the
 * Regional Director said several finished below the minimum. She was right: 12 of 15 did. A daily run's cutoff
 * (`incrementalCutoff`) follows the newest live review forward, so a review older than it is never read again, and
 * `removalPlan` can judge only what a run read. A burst of likely-fake 5★ reviews on 19 Nov stayed counted until a run
 * on 5 Dec happened to cover them, so the screens of 1–4 Dec showed November at 12 and 11 where Google's figures were
 * 6 and 6.
 *
 * With GOOGLE_REVIEWS_RECHECK_RECENT_MONTHS_ENABLED on, an incremental run's cutoff is never later than 00:00 Central
 * on the 1st of the PREVIOUS calendar month. Every daily run then re-reads the current month and the one before it,
 * and a review Google removed from either (or shows again) is marked (or restored) on the next run. A month two back
 * is not re-read: by then its figure has been reported, and `closed-month-changes.ts` says what changed after it
 * closed. An earlier cutoff can only fetch more, never lose a review; the run's per-salon limit (the recheck limit)
 * still bounds it, and `removalPlan` still judges only after the oldest review a salon returned when it hit the limit.
 *
 * Pure: `now` is an argument.
 */

/** `yyyy-mm-01` of the calendar month before the one `day` (`yyyy-mm-dd`) is in. January → the December before. */
export function previousMonthStart(day: string): string {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  return month === 1 ? `${year - 1}-12-01` : `${year}-${String(month - 1).padStart(2, "0")}-01`;
}

/** 00:00 Central on the 1st of the previous calendar month (Central), as an ISO instant. */
export function recentMonthsFloor(now: number): string {
  return googleReviewsDayStartUtc(previousMonthStart(googleReviewsToday(new Date(now))));
}

/**
 * The cutoff an incremental run sends with the recheck on: the run's own cutoff, or the recent-months floor when that
 * is earlier. No cutoff (null: the run reads each salon's newest reviews up to the limit) stays none, since none
 * already reaches further back. An unreadable cutoff is sent as the floor.
 */
export function recheckRecentMonthsCutoff(cutoff: string | null, now: number): string | null {
  if (cutoff === null) return null;
  const floor = recentMonthsFloor(now);
  const parsed = Date.parse(cutoff);
  if (Number.isNaN(parsed)) return floor;
  return parsed <= Date.parse(floor) ? cutoff : floor;
}
