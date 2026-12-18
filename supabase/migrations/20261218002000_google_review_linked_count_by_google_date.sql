-- A review linked to Google counts in the month Google says it was posted.
--
-- WHY. QA after the first live Business Profile backfill, 18 Dec 2026 (Pau:
-- "Make sure it matches google review data, all of it til present"). A review
-- the Apify anchor counted (`anchor_assigned`) is placed for month to date by
-- when Apify first saw it (`counted_at` = `first_seen_at`). Apify also took
-- EDITED OLD reviews for new ones: 373 counted in October a review Google dates
-- 7 Sep 2021; 147 counted in October two reviews posted 30 Sep.
--
-- WHAT. Every anchor-counted review that is linked to its Google review (so its
-- `google_absolute_date` is Google's own `createTime`, filed by the sync) now
-- counts by that date: `counted_at` becomes Google's posting date. Its
-- reporting week does not change (the freeze trigger forbids it), so weekly
-- figures of closed weeks stand; the month figures follow Google.
--
-- ORDER. After 20261218001000 and after a full Business Profile read on the
-- code that files Google's dates (Ask Sunny #1514 and later). Idempotent.

update public.google_reviews r
   set reporting_assignment_status = 'posted_date'
 where r.reporting_assignment_status = 'anchor_assigned'
   and r.reporting_period_id is not null
   and r.gbp_review_id is not null
   and r.gbp_create_time is not null
   and r.google_absolute_date = r.gbp_create_time;
