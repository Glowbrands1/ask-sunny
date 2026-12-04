-- ---------------------------------------------------------------------------
-- Course files own the lessons they create.
--
-- A markdown file under courses/ is published by .github/workflows/publish-courses.yml.
-- source_path is the file's path and the only key that publisher writes by.
-- Null means the lesson was created in the app or imported. Those rows are
-- never updated by the publisher.
--
-- ADDITIVE. One nullable column and one partial unique index.
-- This migration has not been applied. Apply the same SQL on the Ask Sunny
-- project and the Ask Bubbles project before a real publish. Until the column
-- exists, the publisher stops before it writes.
-- ---------------------------------------------------------------------------

alter table public.ai_training_lessons
  add column source_path text;

alter table public.ai_training_lessons
  add constraint ai_training_lessons_source_path_shape
  check (
    source_path is null
    or (
      char_length(source_path) between 12 and 300
      and source_path ~ '^courses/[a-z0-9][a-z0-9./-]{0,240}\.md$'
      and position('..' in source_path) = 0
      and position('//' in source_path) = 0
    )
  );

create unique index ai_training_lessons_source_path_key
  on public.ai_training_lessons (source_path)
  where source_path is not null;

comment on column public.ai_training_lessons.source_path is
  'Repo path (courses/...) of the file that owns this row. Null on lessons created in the app or imported. The course publisher writes a row only when this value is the file it is publishing.';
