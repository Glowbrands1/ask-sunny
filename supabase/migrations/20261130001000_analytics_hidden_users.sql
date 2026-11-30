-- ADMIN ANALYTICS: ACCOUNTS LEFT OUT OF ANALYTICS (Pau, 30 Nov 2026)
--
-- "hide my name and my test", "do not add this here in the view": the owner's own accounts and the QA test accounts
-- filled the top of "Most active leaders" and "Usage by person" (one test account alone had 250 questions), so the
-- page reported testing as adoption. An account listed in `analytics_hidden_users` is left out of the whole Analytics
-- page: the people tables and the roster, the totals, charts and rankings (its activity), and the feedback figures
-- and queue (its ratings). Nothing is deleted: the account, its activity and its feedback stay where they are, and
-- removing the row brings them back.
--
-- Who is listed is data, not code (this repository is public): the rows are inserted in production by email, never
-- named here. The views are restated exactly as production holds them (pg_get_viewdef, 30 Nov 2026), each with one
-- `where`. Same columns, same order, same security_invoker.
--
-- Not applied by the pull request: applied after merge.

create table if not exists public.analytics_hidden_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  reason text not null default '' check (length(reason) <= 200),
  hidden_at timestamptz not null default now()
);

comment on table public.analytics_hidden_users is
  'Accounts left out of admin Analytics (the owner''s own and test accounts). Their rows stay; only the analytics views skip them.';

alter table public.analytics_hidden_users enable row level security;
revoke all on public.analytics_hidden_users from anon, authenticated;

create or replace view public.leader_directory
with (security_invoker = true) as
select
  u.id                     as user_id,
  u.display_name,
  u.email,
  u.role,
  u.status,
  u.scope_level,
  u.scope_primary_area_id,
  u.created_at             as joined_at,
  s.id                     as salon_id,
  s.store_name,
  d.district_label
from public.app_users u
left join public.salons s
  on u.scope_primary_area_id is not null
 and s.salon_number = regexp_replace(u.scope_primary_area_id, '^loc-', '')
left join public.salon_directory d on d.salon_id = s.id
where not exists (select 1 from public.analytics_hidden_users h where h.user_id = u.id);

create or replace view public.activity_attributed
with (security_invoker = true) as
select
  e.occurred_at,
  e.actor_user_id,
  coalesce(e.actor_role, u.role)   as role,
  e.feature,
  e.category,
  coalesce(e.salon_id, u.salon_id) as salon_id,
  e.succeeded,
  e.surface,
  e.turn_kind
from public.activity_unified e
left join public.leader_directory u on u.user_id = e.actor_user_id
where e.actor_user_id is null
   or not exists (select 1 from public.analytics_hidden_users h where h.user_id = e.actor_user_id);

create or replace view public.feedback_attributed
with (security_invoker = true) as
select
  f.id,
  f.activity_event_id,
  f.user_id,
  f.rating,
  f.got_what_needed,
  f.comment,
  f.status,
  f.resolution_note,
  f.resolved_by,
  f.resolved_at,
  f.hidden_at,
  f.hidden_by,
  f.created_at,
  f.updated_at,
  f.client_conversation_id,
  f.client_message_id,
  e.occurred_at,
  e.feature,
  e.category,
  e.surface,
  e.turn_kind,
  e.succeeded,
  coalesce(e.actor_role, l.role)   as role,
  coalesce(e.salon_id, l.salon_id) as salon_id,
  l.display_name,
  l.store_name,
  l.district_label
from public.ask_sunny_feedback f
join public.activity_events e on e.id = f.activity_event_id
left join public.leader_directory l on l.user_id = f.user_id
where not exists (select 1 from public.analytics_hidden_users h where h.user_id = f.user_id);

revoke all on public.leader_directory    from anon, authenticated;
revoke all on public.activity_attributed from anon, authenticated;
revoke all on public.feedback_attributed from anon, authenticated;
