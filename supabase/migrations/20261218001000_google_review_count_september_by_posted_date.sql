-- September 2026 counts by the date Google says each review was posted.
--
-- WHY. Pau, 18 Dec 2026, after QA against the Business Profile API ("i dont
-- want any discrepancies"; asked whether September should be recounted to match
-- Google: "Recount"). Counting by posted date started on 1 October
-- (20261020001100). Before that a review counted only once the Apify sync had
-- anchored its listing (19–21 September), so September held 28 qualifying
-- reviews where Google shows about 99: the rest were stored as history.
--
-- WHAT. The same rule and the same repair as 20261020001100, one month earlier:
--   1. Every listing that starts counting on 1 October starts on 1 September
--      (Central). A listing whose start is later keeps it.
--   2. Every held review that has no reporting week and was posted on or after
--      the new start is assigned to the week it was posted (null-to-week is the
--      one change the freeze trigger allows).
--   3. A review the anchor already counted stays in its week (the freeze
--      trigger), but where that week IS the week it was posted it now counts by
--      its posted date, so its month is the month Google says. On 18 Dec this
--      moves two reviews at 147, posted 30 Sep and first seen 1 Oct, from
--      October to September; their week (27 Sep – 3 Oct) does not change.
--
-- ORDER. Applied after a full Business Profile read has filed every review with
-- Google's posting date (Ask Sunny #1514), so step 2 and step 3 read Google's
-- dates, not Apify's. Removed reviews are untouched: every count leaves them out.
--
-- Idempotent: a second run finds nothing to change.

update public.google_review_locations
   set count_by_posted_date_from = timestamp '2026-09-01 00:00:00' at time zone 'America/Chicago'
 where count_by_posted_date_from = timestamp '2026-10-01 00:00:00' at time zone 'America/Chicago';

update public.google_reviews r
   set reporting_period_id = public.google_review_current_period(least(r.google_absolute_date, now())),
       reporting_assignment_status = 'posted_date'
  from public.google_review_locations l
 where l.id = r.location_id
   and r.reporting_period_id is null
   and r.google_absolute_date is not null
   and l.count_by_posted_date_from is not null
   and r.google_absolute_date >= l.count_by_posted_date_from;

update public.google_reviews r
   set reporting_assignment_status = 'posted_date'
  from public.google_review_locations l, public.google_review_periods p
 where l.id = r.location_id
   and p.id = r.reporting_period_id
   and r.reporting_assignment_status = 'anchor_assigned'
   and r.google_absolute_date is not null
   and l.count_by_posted_date_from is not null
   and r.google_absolute_date >= l.count_by_posted_date_from
   and p.period_start = public.google_review_week_start(least(r.google_absolute_date, now()));
