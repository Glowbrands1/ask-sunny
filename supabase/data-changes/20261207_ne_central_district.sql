-- ============================================================================
-- ONE-TIME, APPROVED DATA CHANGE — NOT A MIGRATION. Run only with approval.
-- ============================================================================
--
-- Approved by Pau, 7 Dec 2026: "instead of district called duga, racahel, just call it what district it is".
-- The district's DM has left the company; the district keeps its six salons (NE Grand Island, NE Kearney,
-- NE Lincoln 27th Street, NE Lincoln O Street, NE Lincoln Pine Lake, KS Manhattan) and is named by its area,
-- NE Central (the name the Leadership Hub's NE Central SD L10 uses).
--
-- Changes ONLY the district label 'Dugan, Rachael' to 'NE Central', on every row (live and superseded, every
-- period), in the four tables that store it:
--   salon_period_attributes, spa_engagement_salon_facts, spa_engagement_manager_facts, spa_wellness_salon_facts.
-- Every view that shows a district (comp sales, bed usage, spa, Google reviews, salon and leader directories)
-- reads these tables, so it follows. Nothing else changes: no salon, number, figure, region, account or scope.
-- No account holds the old id 'dist-dugan-rachael' (checked 7 Dec 2026); the roster's id is now 'dist-ne-central'.
--
-- Future imports keep the name via DISTRICT_RENAMES in src/lib/reporting/district-overrides.ts.
-- SAFE TO RUN TWICE. NOTICEs say how many rows each table changed.
--
-- Run as one transaction:  psql "$DB" -v ON_ERROR_STOP=1 -1 -f <this file>

do $$
declare
  v_table text;
  v_rows  integer;
begin
  foreach v_table in array array['salon_period_attributes', 'spa_engagement_salon_facts', 'spa_engagement_manager_facts', 'spa_wellness_salon_facts'] loop
    execute format('update public.%I set district_label = %L where district_label = %L', v_table, 'NE Central', 'Dugan, Rachael');
    get diagnostics v_rows = row_count;
    raise notice '%: % row(s) now NE Central', v_table, v_rows;
  end loop;
end $$;
