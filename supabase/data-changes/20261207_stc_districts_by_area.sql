-- ============================================================================
-- ONE-TIME, APPROVED DATA CHANGE — NOT A MIGRATION. Run only with approval.
-- ============================================================================
--
-- Approved by Pau, 7 Dec 2026: "instead of district called duga, racahel, just call it what district it is", then,
-- asked whether the other two districts should be named by area too: "YES".
-- The three STC reporting districts are named by their area, as the Leadership Hub's SD L10s are, instead of by
-- the DM who runs them. Each keeps its salons:
--   'Dugan, Rachael'    -> 'NE Central'   (NE Grand Island, NE Kearney, NE Lincoln 27th Street, NE Lincoln O Street,
--                                          NE Lincoln Pine Lake, KS Manhattan)
--   'Cotton, Sarah'     -> 'Omaha NE'     (NE Omaha 132nd and Maple, NE Omaha 144th and Center, NE Omaha Pacific,
--                                          MO St Joseph, MO Kansas City Liberty, MO Kansas City Wornall)
--   'Harrison, Shelley' -> 'Kansas City'  (KS Lawrence, KS Overland Park, KS Shawnee Mission Pkwy)
--
-- Changes ONLY the district label, on every row (live and superseded, every period), in the four tables that store
-- it: salon_period_attributes, spa_engagement_salon_facts, spa_engagement_manager_facts, spa_wellness_salon_facts.
-- Every view that shows a district (comp sales, bed usage, spa, Google reviews, salon and leader directories) reads
-- these tables, so it follows. Nothing else changes: no salon, number, figure, region, account or scope. Region
-- labels ('Patterson, Madeline') are not district labels and are untouched.
-- No account holds a scope on the old ids (dist-dugan-rachael, dist-cotton-sarah, dist-harrison-shelley; checked
-- 7 Dec 2026); the roster's ids are now dist-ne-central, dist-omaha-ne and dist-kansas-city.
--
-- Future imports keep the names via DISTRICT_RENAMES in src/lib/reporting/district-overrides.ts.
-- SAFE TO RUN TWICE. NOTICEs say how many rows each table and name changed.
--
-- Run as one transaction:  psql "$DB" -v ON_ERROR_STOP=1 -1 -f <this file>

do $$
declare
  v_table text;
  v_from  text;
  v_to    text;
  v_rows  integer;
begin
  foreach v_table in array array['salon_period_attributes', 'spa_engagement_salon_facts', 'spa_engagement_manager_facts', 'spa_wellness_salon_facts'] loop
    for v_from, v_to in select * from (values ('Dugan, Rachael', 'NE Central'), ('Cotton, Sarah', 'Omaha NE'), ('Harrison, Shelley', 'Kansas City')) as r(f, t) loop
      execute format('update public.%I set district_label = %L where district_label = %L', v_table, v_to, v_from);
      get diagnostics v_rows = row_count;
      raise notice '%: % row(s) now %', v_table, v_rows, v_to;
    end loop;
  end loop;
end $$;
