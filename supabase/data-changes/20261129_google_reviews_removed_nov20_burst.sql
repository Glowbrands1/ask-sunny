-- ============================================================================
-- ONE-TIME, APPROVED DATA CHANGE — NOT A MIGRATION. Already run (29 Nov 2026).
-- ============================================================================
--
-- Approved by the owner, 29 Nov 2026: "the 30 deleted review should be taken out of Sunny's count so the numbers
-- match Google" (Option 1: mark them, as Ask Bubbles does; never delete).
--
-- On 20 Nov 2026 about thirty 5-star reviews arrived in bursts seconds apart across salons (04:02–04:28 and
-- 15:40–15:47 UTC), plus four at 140 on 23 Nov, and Google removed them: every daily run since asked for each
-- salon's reviews after 19 Nov 22:08 and never returned them, while the same salons' other reviews came back daily.
--
-- Marks them `removed_from_google_at` (migration 20261129002000), so every count and list leaves them out. Rows,
-- reporting periods and anchors are untouched. Run on 29 Nov 2026 ~22:30 UTC: 30 rows, all 5-star, all counted.
--   140: 4  147: 4  148: 4  409: 4  144: 2  146: 2  231: 2  254: 2  141, 143, 306, 307, 314, 373: 1 each
-- Totals after: google_reviews_enriched 1592 → 1562; counted (google_review_location_periods.all_reviews) 374 → 344.
-- From now on the daily sync marks and restores reviews itself (src/lib/reviews/apify/removed.ts).

with last_run as (
  select reviews_since, started_at
    from google_review_apify_runs
   where kind = 'incremental' and status in ('succeeded', 'partial')
   order by started_at desc
   limit 1
)
update public.google_reviews r
   set removed_from_google_at = now()
  from last_run lr
 where coalesce(r.google_absolute_date, r.google_estimated_at) > lr.reviews_since
   and r.last_seen_at < lr.started_at
   and r.removed_from_google_at is null;

-- UNDO (restores all thirty, nothing else was marked on 29 Nov):
--   update public.google_reviews set removed_from_google_at = null
--    where removed_from_google_at >= '2026-11-29' and removed_from_google_at < '2026-11-30';
