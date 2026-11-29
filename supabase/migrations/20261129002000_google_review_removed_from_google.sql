-- ============================================================================
-- A REVIEW GOOGLE REMOVED IS LEFT OUT OF EVERY COUNT (owner, 29 Nov 2026)
-- ============================================================================
--
-- On 20 Nov 2026 about thirty 5-star reviews arrived in bursts seconds apart across salons, and Google removed them
-- within days. We had filed them, and a filed review was never taken back out, so salon totals, ratings and the
-- chat kept them ("the 30 deleted review should be taken out of Sunny's count so the numbers match Google").
--
-- The same mechanism as Ask Bubbles' `removed_at` (20261013001000_google_reviews.sql there), ported:
--   * `removed_from_google_at`: when a run first found the review gone from Google. Null for every review today.
--     The daily Apify sync sets it for a held review in the window a run read that the run did not return, and
--     clears it when Google shows the review again (`lib/reviews/apify/removed.ts`). Nothing is deleted.
--   * Every view that counts or lists reviews leaves a removed review out. The row stays, with its write-once
--     reporting period (frozen by google_reviews_freeze_period), so restoring it puts it back exactly where it was.
--
-- The views are re-created from their live definitions (pg_get_viewdef, 29 Nov 2026) with only the filter added;
-- every column keeps its name, type and position.

alter table public.google_reviews
  add column if not exists removed_from_google_at timestamptz;

comment on column public.google_reviews.removed_from_google_at is
  'When a sync first found this review gone from Google (null: on Google as far as we know). Every count and list leaves it out; it is cleared if Google shows the review again. Set and cleared by lib/reviews/apify/removed.ts.';

create index if not exists google_reviews_removed_from_google_idx
  on public.google_reviews (location_id)
  where removed_from_google_at is not null;

-- ---- the review list the app, the dashboard and the chat read -------------------------------------------------
create or replace view public.google_reviews_enriched as
 SELECT r.id,
    r.source,
    r.external_review_id,
    r.store_code,
    r.location_id,
    l.salon_id,
    d.salon_number,
    d.store_name AS location_name,
    d.district_label AS district,
    d.region_label AS region,
    l.google_location_label,
    l.website_url,
    l.listing_state,
    r.reviewer_name,
    r.rating,
    r.review_text,
    r.google_relative_date_text,
    r.google_absolute_date,
    r.google_estimated_at,
    r.first_seen_at,
    r.last_seen_at,
    r.first_seen_week,
    r.has_owner_response,
    r.owner_response_text,
    r.owner_response_date_text,
    r.response_status,
    r.eligible_for_weekly_count,
    r.reporting_period_id,
    r.reporting_assignment_status,
    p.period_start,
    p.period_end,
    p.status AS period_status,
    r.feed_position,
    r.feed_run_id,
    r.parser_version,
    r.created_at,
    r.updated_at,
        CASE
            WHEN (r.reporting_period_id IS NULL) THEN NULL::timestamp with time zone
            WHEN (r.reporting_assignment_status = 'posted_date'::google_review_assignment_status) THEN r.google_absolute_date
            ELSE r.first_seen_at
        END AS counted_at
   FROM (((google_reviews r
     JOIN google_review_locations l ON ((l.id = r.location_id)))
     LEFT JOIN google_review_periods p ON ((p.id = r.reporting_period_id)))
     LEFT JOIN salon_directory d ON ((d.salon_id = l.salon_id)))
  WHERE (r.removed_from_google_at IS NULL);

-- ---- per salon, per reporting period ------------------------------------------------------------------------------
create or replace view public.google_review_location_periods as
 SELECT r.location_id,
    r.store_code,
    r.reporting_period_id,
    p.period_start,
    p.period_end,
    count(*) AS all_reviews,
    count(*) FILTER (WHERE r.eligible_for_weekly_count) AS qualifying_reviews,
    count(*) FILTER (WHERE (NOT r.eligible_for_weekly_count)) AS critical_reviews,
    count(*) FILTER (WHERE (r.response_status = 'needs_response'::google_review_response_status)) AS unanswered,
    count(*) FILTER (WHERE ((r.response_status = 'needs_response'::google_review_response_status) AND (r.rating <= 2))) AS critical_unanswered,
    count(*) FILTER (WHERE (r.rating = 1)) AS rating_1,
    count(*) FILTER (WHERE (r.rating = 2)) AS rating_2,
    count(*) FILTER (WHERE (r.rating = 3)) AS rating_3,
    count(*) FILTER (WHERE (r.rating = 4)) AS rating_4,
    count(*) FILTER (WHERE (r.rating = 5)) AS rating_5,
    sum(r.rating) AS rating_sum,
    min(r.first_seen_at) AS first_seen_at,
    max(r.first_seen_at) AS last_seen_at
   FROM (google_reviews r
     JOIN google_review_periods p ON ((p.id = r.reporting_period_id)))
  WHERE (r.removed_from_google_at IS NULL)
  GROUP BY r.location_id, r.store_code, r.reporting_period_id, p.period_start, p.period_end;

-- ---- reviews held from before a salon started counting -------------------------------------------------------------
create or replace view public.google_review_location_backlog as
 SELECT location_id,
    store_code,
    count(*) AS historical_reviews,
    count(*) FILTER (WHERE eligible_for_weekly_count) AS historical_qualifying,
    count(*) FILTER (WHERE (response_status = 'needs_response'::google_review_response_status)) AS historical_unanswered,
    count(*) FILTER (WHERE ((response_status = 'needs_response'::google_review_response_status) AND (rating <= 2))) AS historical_critical_unanswered,
    sum(rating) AS rating_sum,
    min(COALESCE(google_estimated_at, first_seen_at)) AS oldest_estimated_at,
    max(COALESCE(google_estimated_at, first_seen_at)) AS newest_estimated_at
   FROM google_reviews r
  WHERE ((reporting_period_id IS NULL) AND (removed_from_google_at IS NULL))
  GROUP BY location_id, store_code;

-- ---- the salon list's held / historical counts (the anchor's reviewer name is kept even if removed) ------------------
create or replace view public.google_review_location_directory as
 SELECT l.id AS location_id,
    l.store_code,
    l.salon_id,
    d.salon_number,
    d.store_name AS location_name,
    d.district_label AS district,
    d.region_label AS region,
    l.google_location_label,
    l.website_url,
    l.listing_state,
    l.is_active,
    l.counted_through_external_review_id,
    l.counted_through_set_at,
    ( SELECT r.reviewer_name
           FROM google_reviews r
          WHERE ((r.location_id = l.id) AND (r.external_review_id = l.counted_through_external_review_id))) AS counted_through_reviewer,
    ( SELECT count(*) AS count
           FROM google_reviews r
          WHERE ((r.location_id = l.id) AND (r.reporting_period_id IS NULL) AND (r.removed_from_google_at IS NULL))) AS historical_reviews,
    ( SELECT count(*) AS count
           FROM google_reviews r
          WHERE ((r.location_id = l.id) AND (r.removed_from_google_at IS NULL))) AS held_reviews
   FROM (google_review_locations l
     LEFT JOIN salon_directory d ON ((d.salon_id = l.salon_id)));

-- ---- the period summary's opening review ---------------------------------------------------------------------------
create or replace view public.google_review_period_summary as
 SELECT p.id AS period_id,
    p.period_start,
    p.period_end,
    p.status AS period_status,
    lp.location_id,
    lp.store_code,
    d.store_name AS location_name,
    d.district_label AS district,
    lp.all_reviews,
    lp.qualifying_reviews,
    lp.critical_reviews,
    COALESCE(a.ending_external_review_id, l.counted_through_external_review_id) AS ending_anchor_review_id,
    COALESCE(a.ending_reviewer_name, dir.counted_through_reviewer) AS ending_anchor_reviewer,
    (a.id IS NOT NULL) AS anchor_snapshotted,
    (array_agg(r.external_review_id ORDER BY r.first_seen_at, r.id))[1] AS opening_review_id,
    (array_agg(r.reviewer_name ORDER BY r.first_seen_at, r.id))[1] AS opening_reviewer
   FROM ((((((google_review_periods p
     JOIN google_review_location_periods lp ON ((lp.reporting_period_id = p.id)))
     JOIN google_review_locations l ON ((l.id = lp.location_id)))
     LEFT JOIN google_review_location_directory dir ON ((dir.location_id = lp.location_id)))
     LEFT JOIN salon_directory d ON ((d.salon_id = l.salon_id)))
     LEFT JOIN google_review_period_anchors a ON (((a.period_id = p.id) AND (a.location_id = lp.location_id))))
     LEFT JOIN google_reviews r ON (((r.reporting_period_id = p.id) AND (r.location_id = lp.location_id) AND r.eligible_for_weekly_count AND (r.removed_from_google_at IS NULL))))
  GROUP BY p.id, p.period_start, p.period_end, p.status, lp.location_id, lp.store_code, d.store_name, d.district_label, lp.all_reviews, lp.qualifying_reviews, lp.critical_reviews, a.ending_external_review_id, l.counted_through_external_review_id, a.ending_reviewer_name, dir.counted_through_reviewer, a.id;

-- ---- the Apify listings admin view (its newest-review date no longer counts a removed review either) ----------------
create or replace view public.google_review_apify_locations as
 SELECT l.store_code,
    d.salon_number,
    d.store_name AS location_name,
    d.district_label AS district,
    l.google_location_label,
    l.listing_state,
    l.is_active,
    l.google_place_id,
    l.google_cid,
    l.google_maps_url,
    l.canonical_google_name,
    l.canonical_google_address,
    l.expected_street_address,
    l.expected_city,
    l.expected_state,
    l.expected_postal_code,
    l.expected_country,
    l.expected_street_hint,
    l.apify_source_status,
    l.apify_last_verified_at,
    l.apify_verification_note,
    l.discovery_status,
    l.discovered_place_id,
    l.discovered_name,
    l.discovered_address,
    l.discovered_maps_url,
    l.discovered_cid,
    l.discovery_candidate_count,
    l.discovered_at,
    l.discovery_note,
    l.discovery_query,
    (l.counted_through_external_review_id IS NOT NULL) AS counting_active,
    COALESCE(stats.reviews_total, (0)::bigint) AS reviews_total,
    COALESCE(stats.reviews_from_apify, (0)::bigint) AS reviews_from_apify,
    COALESCE(stats.reviews_from_brave, (0)::bigint) AS reviews_from_brave,
    stats.latest_published_at,
    stats.latest_seen_at
   FROM ((google_review_locations l
     LEFT JOIN salon_directory d ON ((d.salon_id = l.salon_id)))
     LEFT JOIN LATERAL ( SELECT count(*) AS reviews_total,
            count(*) FILTER (WHERE (r.last_ingestion_source = 'apify'::google_review_ingestion_source)) AS reviews_from_apify,
            count(*) FILTER (WHERE (r.last_ingestion_source = 'brave_extension'::google_review_ingestion_source)) AS reviews_from_brave,
            max(COALESCE(r.google_absolute_date, r.google_estimated_at)) AS latest_published_at,
            max(r.last_seen_at) AS latest_seen_at
           FROM google_reviews r
          WHERE ((r.location_id = l.id) AND (r.removed_from_google_at IS NULL))) stats ON (true));

-- ---- the source reconciliation admin view ---------------------------------------------------------------------------
create or replace view public.google_review_source_reconciliation as
 WITH per_location AS (
         SELECT l.store_code,
            count(r.id) AS reviews_total,
            count(r.id) FILTER (WHERE (r.first_ingestion_source = 'apify'::google_review_ingestion_source)) AS discovered_by_apify,
            count(r.id) FILTER (WHERE (r.first_ingestion_source = 'brave_extension'::google_review_ingestion_source)) AS discovered_by_brave,
            count(r.id) FILTER (WHERE (r.first_ingestion_source IS DISTINCT FROM r.last_ingestion_source)) AS seen_by_both_sources,
            count(r.id) FILTER (WHERE (r.google_absolute_date IS NOT NULL)) AS with_publication_time
           FROM (google_review_locations l
             LEFT JOIN google_reviews r ON (((r.location_id = l.id) AND (r.removed_from_google_at IS NULL))))
          GROUP BY l.store_code
        ), suspected AS (
         SELECT l.store_code,
            count(*) AS suspected_duplicates
           FROM ((google_reviews a
             JOIN google_reviews b ON (((b.location_id = a.location_id) AND (b.id <> a.id) AND (b.external_review_id <> a.external_review_id) AND (lower(btrim(b.reviewer_name)) = lower(btrim(a.reviewer_name))) AND (b.rating = a.rating) AND (a.first_ingestion_source = 'brave_extension'::google_review_ingestion_source) AND (b.first_ingestion_source = 'apify'::google_review_ingestion_source) AND ((a.google_absolute_date IS NULL) OR (b.google_absolute_date IS NULL) OR (abs(EXTRACT(epoch FROM (b.google_absolute_date - a.google_absolute_date))) < (86400)::numeric)))))
             JOIN google_review_locations l ON ((l.id = a.location_id)))
          WHERE ((a.removed_from_google_at IS NULL) AND (b.removed_from_google_at IS NULL))
          GROUP BY l.store_code
        )
 SELECT p.store_code,
    p.reviews_total,
    p.discovered_by_apify,
    p.discovered_by_brave,
    p.seen_by_both_sources,
    p.with_publication_time,
    COALESCE(s.suspected_duplicates, (0)::bigint) AS suspected_duplicates
   FROM (per_location p
     LEFT JOIN suspected s ON ((s.store_code = p.store_code)));

-- ---- keep every view exactly as locked down as before (live, 29 Nov 2026: security_invoker, service_role only) -------
alter view public.google_reviews_enriched set (security_invoker = true);
alter view public.google_review_location_periods set (security_invoker = true);
alter view public.google_review_location_backlog set (security_invoker = true);
alter view public.google_review_location_directory set (security_invoker = true);
alter view public.google_review_period_summary set (security_invoker = true);
alter view public.google_review_apify_locations set (security_invoker = true);
alter view public.google_review_source_reconciliation set (security_invoker = true);

revoke all on public.google_reviews_enriched, public.google_review_location_periods, public.google_review_location_backlog,
  public.google_review_location_directory, public.google_review_period_summary, public.google_review_apify_locations,
  public.google_review_source_reconciliation from anon, authenticated;
