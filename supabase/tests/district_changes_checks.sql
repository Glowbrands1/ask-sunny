-- District changes (20261229001000), on a throwaway local database (never a real one):
--   psql -h /tmp -p 55432 -U postgres -q -f supabase/tests/district_changes_checks.sql
-- It makes its own small copies of the tables the update touches. Ends with DISTRICT SQL OK, or stops at the first error.
\set ON_ERROR_STOP on
create role anon; create role authenticated; create role service_role bypassrls;
create table public.app_users(id uuid primary key);
create table public.salons(id uuid primary key default gen_random_uuid(), salon_number text);
create table public.report_periods(id uuid primary key default gen_random_uuid(), period_end date);
create table public.salon_period_attributes(salon_id uuid, period_id uuid, district_label text);
create table public.spa_engagement_salon_facts(salon_id uuid, period_id uuid, district_label text);
create table public.spa_wellness_salon_facts(salon_id uuid, period_id uuid, district_label text);
\ir ../migrations/20261229001000_reporting_district_changes.sql
insert into salons(salon_number) values ('0307'),('0309');
insert into report_periods(period_end) values ('2026-12-31'),('2027-01-10'),('2027-02-07'),('2027-03-31');
insert into salon_period_attributes select s.id,p.id,'A' from salons s, report_periods p;
insert into spa_engagement_salon_facts select s.id,p.id,'A' from salons s, report_periods p;
insert into spa_wellness_salon_facts select s.id,p.id,'A' from salons s, report_periods p;
create function pg_temp.lab(n text) returns text language sql as $$ select string_agg(a.district_label||b.district_label||c.district_label, ' ' order by p.period_end) from report_periods p join salons s on s.salon_number=n join salon_period_attributes a on a.salon_id=s.id and a.period_id=p.id join spa_engagement_salon_facts b on b.salon_id=s.id and b.period_id=p.id join spa_wellness_salon_facts c on c.salon_id=s.id and c.period_id=p.id $$;
create function pg_temp.want(n text, w text) returns void language plpgsql as $$ begin if pg_temp.lab(n) is distinct from w then raise exception 'want % got %', w, pg_temp.lab(n); end if; end $$;
grant select, update on all tables in schema public to service_role;
set role service_role;
select save_district_changes('[{"kind":"move","location_id":"loc-0307","district":"BB","from_district":"A","effective":"2027-01-05"},{"kind":"manager","district":"BB","manager":"Marlowe, Quill","effective":"2027-01-05"}]','x@example.com');
select pg_temp.want('0307','AAA BBBBBB BBBBBB BBBBBB'); select pg_temp.want('0309','AAA AAA AAA AAA');
select save_district_changes('[{"kind":"move","location_id":"loc-0307","district":"CC","from_district":"BB","effective":"2027-02-01"}]','x@example.com');
select pg_temp.want('0307','AAA BBBBBB CCCCCC CCCCCC');
select cancel_district_change(id,'2027-01-20','x') from district_changes where district='CC';
select pg_temp.want('0307','AAA BBBBBB BBBBBB BBBBBB');
do $$ begin if (select cancel_district_change(id,'2027-01-20','x') from district_changes where kind='move' and district='BB') then raise exception 'started change was cancelled'; end if; end $$;
-- all or nothing
do $$ begin perform save_district_changes('[{"kind":"move","location_id":"loc-0309","district":"DD","from_district":"A","effective":"2027-01-01"},{"kind":"manager","district":"X","effective":"2027-01-01"}]','x'); raise exception 'accepted'; exception when check_violation then null; end $$;
select pg_temp.want('0309','AAA AAA AAA AAA');
set role authenticated;
do $$ begin perform * from district_changes; raise exception 'read'; exception when insufficient_privilege then null; end $$;
do $$ begin perform save_district_changes('[]','x'); raise exception 'ran'; exception when insufficient_privilege then null; end $$;
\echo DISTRICT SQL OK
