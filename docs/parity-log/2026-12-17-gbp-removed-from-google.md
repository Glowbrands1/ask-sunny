# 17 Dec 2026 — Google Business Profile sync marks reviews Google removed

**Ask Sunny only; Ask Bubbles already has it.** Ask Bubbles' Google sync sets
`removed_at` after a complete read of a listing (`src/lib/google-reviews/`), and
its counts leave those reviews out. Ask Sunny's Business Profile sync only
reported `unmatchedStored`, so after the cutover from Apify (whose own removal
check set `removed_from_google_at`) reviews Google had removed kept counting:
Sept 116 vs Google's 104, Oct 166 vs 155, Nov 105 vs 99.

Ask Sunny now marks `removed_from_google_at` from a full read (once a day at
09 UTC, plus admin backfills), restores a review Google shows again, never
marks a needs-review candidate, and refuses more than 40 at one salon per run.
Nothing to port back.
