-- ---------------------------------------------------------------------------
-- DISTRICTS THAT ADMINISTRATORS CHANGE THEMSELVES (Madeline, 25 Dec 2026: "Marissa and I need to be able to manage users
-- and districts ourselves ... without having to prompt or request a change every time something changes in our team").
--
-- `district_changes`: one row per saved change, each with a first day. The app replays them, in date order, on its
-- checked-in roster (src/lib/districts). Nothing before the first day changes. An empty table changes nothing.
--
-- `woven_position_holds`: accounts whose role and area an administrator set by hand on the Leadership Hub's People page.
-- The nightly Woven position sync leaves those two alone; a termination in Woven still turns the account off.
--
-- Saving a move also corrects the district on reports already stored for periods that end on or after its first day.
-- Earlier periods are never touched. Woven is not written to.
--
-- ADDITIVE ONLY: two new tables and three functions. Applying it changes no existing row.
-- RLS is on with no policies: only the server's secret key reads or writes.
-- ---------------------------------------------------------------------------

create table public.district_changes (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('move', 'manager')),
  -- The app's id for the salon, `loc-` and its number. Null when the change is who runs the district.
  location_id text check (location_id ~ '^loc-[A-Za-z0-9-]{1,16}$'),
  district text not null check (length(btrim(district)) between 2 and 60),
  from_district text,
  -- "Last, First"; null: nobody runs it.
  manager text check (manager is null or length(btrim(manager)) between 3 and 120),
  effective date not null,
  created_at timestamptz not null default clock_timestamp(),
  created_by text not null,
  cancelled_at timestamptz,
  cancelled_by text,
  check ((kind = 'move') = (location_id is not null)),
  check ((cancelled_at is null) = (cancelled_by is null))
);
create index district_changes_in_force_idx on public.district_changes (effective, created_at) where cancelled_at is null;

create table public.woven_position_holds (
  app_user_id uuid primary key references public.app_users (id) on delete cascade,
  held_by text not null,
  held_at timestamptz not null default now()
);

alter table public.district_changes enable row level security;
alter table public.district_changes force row level security;
alter table public.woven_position_holds enable row level security;
alter table public.woven_position_holds force row level security;
revoke all on public.district_changes, public.woven_position_holds from public, anon, authenticated;
grant all on public.district_changes, public.woven_position_holds to service_role;

-- One salon's stored reports, for periods ending on or after p_from: the latest saved move that had started by the end of
-- the period, else p_fallback (the district it had before).
create function public.relabel_salon_district(p_location text, p_from date, p_fallback text)
returns void language plpgsql set search_path = '' as $$
declare
  t text;
begin
  foreach t in array array['salon_period_attributes', 'spa_engagement_salon_facts', 'spa_wellness_salon_facts'] loop
    execute format($q$
      update public.%I f set district_label = d.label
      from public.salons s, public.report_periods p,
      lateral (select coalesce((
        select c.district from public.district_changes c
        where c.kind = 'move' and c.cancelled_at is null and c.location_id = $1 and c.effective <= p.period_end
        order by c.effective desc, c.created_at desc limit 1), $3) as label) d
      where f.salon_id = s.id and f.period_id = p.id and s.salon_number = substr($1, 5) and p.period_end >= $2
        and d.label is not null and f.district_label is distinct from d.label
    $q$, t) using p_location, p_from, p_fallback;
  end loop;
end $$;

-- All of the changes are saved, with the reports corrected, or none are.
create function public.save_district_changes(p_changes jsonb, p_by text)
returns void language plpgsql set search_path = '' as $$
declare
  c jsonb;
begin
  for c in select value from jsonb_array_elements(p_changes) loop
    insert into public.district_changes (kind, location_id, district, from_district, manager, effective, created_by)
    values (c ->> 'kind', c ->> 'location_id', c ->> 'district', c ->> 'from_district', c ->> 'manager', (c ->> 'effective')::date, p_by);
    if c ->> 'kind' = 'move' then
      perform public.relabel_salon_district(c ->> 'location_id', (c ->> 'effective')::date, c ->> 'from_district');
    end if;
  end loop;
end $$;

-- Takes back a change that has not started by p_today. False when there is no such change.
create function public.cancel_district_change(p_id uuid, p_today date, p_by text)
returns boolean language plpgsql set search_path = '' as $$
declare
  c public.district_changes;
begin
  update public.district_changes set cancelled_at = now(), cancelled_by = p_by
  where id = p_id and cancelled_at is null and effective > p_today returning * into c;
  if c.id is null then return false; end if;
  if c.kind = 'move' then perform public.relabel_salon_district(c.location_id, c.effective, c.from_district); end if;
  return true;
end $$;

revoke all on function public.relabel_salon_district(text, date, text), public.save_district_changes(jsonb, text), public.cancel_district_change(uuid, date, text) from public, anon, authenticated;
grant execute on function public.relabel_salon_district(text, date, text), public.save_district_changes(jsonb, text), public.cancel_district_change(uuid, date, text) to service_role;
