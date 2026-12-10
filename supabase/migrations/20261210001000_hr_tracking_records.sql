-- HR'S TRACKING SPREADSHEET, READABLE BY THE AI (HR, 9 Dec 2026)
--
-- HR checks every incoming corrective action against her own spreadsheet: "did they have any other corrective
-- actions? ... they had one 2 months ago, so what they're submitting as a verbal really should be a written." The
-- forms on file only go back to when the app started taking them, so the AI could not see that history. Pau: upload
-- the spreadsheet "so that they can reference to it". Each row here is one line of that spreadsheet (a CA, an exit, an
-- offer, a transfer/PIP/promotion) from before the app, uploaded by HR or an administrator on Form Monitoring
-- (`src/lib/forms/hr-tracking-import.ts`): each upload replaces the earlier one's rows, so when HR updates her
-- spreadsheet and uploads it again, the AI reads the new lines. The AI reads them through find_past_forms, for HR approvers and administrators only
-- (`src/lib/forms/hr-tracking-read.ts`): the rows hold HR's own notes.
--
-- The rows are real employees' records: they are loaded in production from HR's file, never written here (this
-- repository is public). Nothing else reads or changes this table, and removing its rows changes nothing else.
--
-- Not applied by the pull request: applied after merge.

create table if not exists public.hr_tracking_records (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('corrective_action', 'termination', 'offer', 'personnel_change')),
  employee_name text not null check (length(employee_name) between 1 and 200),
  employee_name_folded text not null check (length(employee_name_folded) between 1 and 200),
  location text check (length(location) <= 200),
  record_date date,
  decided_date date,
  level text check (level in ('coaching', 'verbal', 'written', 'final', 'termination')),
  summary text check (length(summary) <= 2000),
  notes text check (length(notes) <= 2000),
  details text check (length(details) <= 4000),
  source_sheet text not null check (length(source_sheet) <= 200),
  source_row integer not null,
  import_batch text not null check (length(import_batch) <= 300),
  imported_at timestamptz not null default now(),
  unique (source_sheet, source_row)
);

create index if not exists hr_tracking_records_name_idx on public.hr_tracking_records (employee_name_folded);

comment on table public.hr_tracking_records is
  'HR''s tracking spreadsheet (CAs, exits, offers, transfers from before the app), one row per line. Uploaded by HR on Form Monitoring (each upload replaces the last); read by the AI for HR approvers and administrators only.';

alter table public.hr_tracking_records enable row level security;
revoke all on public.hr_tracking_records from anon, authenticated;
