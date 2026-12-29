# AI Training > Assignments: the reviewer's grid updates (29 Dec 2026)

The same change is made in Ask Bubbles and in the Leadership Hub, in one pull request each. `src/lib/ai-training/assignments.ts` is the
same file in all three.

- A missed half (or week) is filled first by the next submission, approved or not. Late work reads "Done, late" once
  approved, with the day it was sent.
- The current month first, then past months; the number of submissions; Late and Extended totals; a weekly grid.
- The tracker is read-only here. It is changed in the Leadership Hub, which confirms each change and keeps the history,
  extensions and who is weekly. This app's own `ai_assignment_people` / `ai_assignment_marks` rows are read only while the
  Hub sends no list.
