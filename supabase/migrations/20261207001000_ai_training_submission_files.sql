-- ---------------------------------------------------------------------------
-- AI TRAINING: ATTACH A FILE TO A SUBMISSION (Pau, 7 Dec 2026).
--
-- A manager wrote: "I was not able to upload my lesson 4 through the new
-- leadership hub." and then "I can see the option to submit, but I cannot
-- attach a document." The submit form took a written response and a link
-- only. It now also takes up to 5 files, in all three apps (Ask Sunny, Ask
-- Bubbles, the Leadership Hub), with the same rules:
--
--   * PDF, Word (docx), Excel (xlsx), PowerPoint (pptx), PNG, JPG.
--   * 25 MB each, 5 files at most on one submission.
--
-- ADDITIVE ONLY: one new private bucket and one new column with a default.
-- Existing submissions get `files = []` and read exactly as before.
--
-- THE BUCKET IS PRIVATE AND HAS NO POLICIES, like `training-videos`: no browser
-- role can list, read or write an object. Every write is a one-time signed
-- upload address the server mints for one path inside the author's own folder
-- (derived from their sign-in, never from the browser); every read is a signed
-- link the server mints after checking the reader is the author or an AI
-- Training reviewer (`src/lib/ai-training/files.server.ts`).
--
-- Removing a file from a submission only unlists it; the object stays.
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'ai-training-files',
  'ai-training-files',
  false,
  -- 25 MB: `AI_TRAINING_FILE_MAX_BYTES` in src/lib/ai-training/files.ts is the
  -- same number (a test reads this file to prove it).
  26214400,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/png',
    'image/jpeg'
  ]
)
on conflict (id) do nothing;

-- [{ name, path, size }, ...]: what the author attached, in their order.
alter table public.ai_training_submissions
  add column if not exists files jsonb not null default '[]'::jsonb;

alter table public.ai_training_submissions
  drop constraint if exists ai_training_submissions_files_check;
alter table public.ai_training_submissions
  add constraint ai_training_submissions_files_check
  check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 5);
