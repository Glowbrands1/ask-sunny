# 2026-12-10 — Google reviews: re-read this month and last; say what Google removed after a month closed

**To be ported to Ask Bubbles** (the mechanism, not Sun Tan City's data), in a follow-up batch.

Report (two District Managers and a Regional Director of Operations, 10 Dec 2026): "the Ask Sunny screenshot showed
all salons at 10+ November Google reviews, but several finished below the minimum". The Regional Director was right:
12 of 15 salons finished November below 10. Two causes, two default-off flags (both in `production-flags.json`'s
`off` list and in `flags-off-parity.test.ts`):

- `GOOGLE_REVIEWS_RECHECK_RECENT_MONTHS_ENABLED`: an incremental Apify run's cutoff is never later than 00:00 Central
  on the 1st of the previous month (`src/lib/reviews/apify/recheck.ts`), and its per-salon limit is
  `APIFY_REVIEW_RECHECK_LIMIT_PER_LOCATION` (default 60, bounds 1–200), so `removalPlan` re-judges every review of the
  current and previous month on every daily run. Before, the cutoff followed the newest live review forward and a
  review Google removed later was only caught when a run happened to cover it (a 19 Nov burst stayed counted until a
  5 Dec run).
- `GOOGLE_REVIEWS_CLOSED_MONTH_CHANGES_ENABLED`: each closed month on the month-by-month table, the leaderboard's
  single-month period, the chat block and the loop's `read_reviews` also carries `removedAfterClose` /
  `removed_after_close` (reviews counted in that month that Google removed after it ended, Central), and the model is
  told the figure is after Google's removals. No migration: `counted_at` is worked out from `google_reviews` by the
  view's rule (`src/lib/reviews/closed-month-changes.ts`, held to the view's SQL by its test).

## Ask Bubbles (looked at, not edited)

- Bubbles' removal mechanism is `google_reviews.removed_at`, set by `google_review_apply_reviews` when a sync read a
  location **completely** (`p_complete`, every page of the Business Profile API, guarded by
  `google_review_removal_guard`). A complete read judges every held review, so cause A (an incremental cutoff that
  never re-reads older months) does not appear to apply there; worth confirming that syncs are routinely complete.
- Cause B does apply in principle: Bubbles' counts leave `removed_at` reviews out (e.g. the goal and summary views),
  so a closed month's figure can drop after it ended with nothing on screen. The port is the `removedAfterClose`
  mechanism over Bubbles' `monthly-progress.ts` (whose months come from `google_review_goal_counts_v2`) and its chat
  readers, behind the same flag name.
