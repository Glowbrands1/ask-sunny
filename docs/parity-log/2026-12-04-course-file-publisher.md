# Course-file publisher stays in this repository

**Change:** markdown under `courses/` is published by a workflow in this
repository into both apps' training tables. Ask Bubbles does not get a copy
of the workflow. Its database needs the same nullable `source_path` column
before a real publish; that SQL is
`supabase/migrations/20261204001000_ai_training_lesson_source_path.sql` and
it has not been applied.

**Ask Bubbles:** not ported. Lessons are authored here. The in-app editor
there is unchanged.
