# A Google Reviews read stopped for taking too long is asked once more (30 Dec 2026)

Ask Sunny only.

- 30 Dec 2026, 9:33 AM Central: "google reviews" got "couldn't be pulled just now" because the read of
  `google_review_location_directory` hit the database's statement limit (57014).
- That view counts every review of every listing twice; one count was not used and the
  other comes from the backlog read, so they are no longer asked for. A read stopped with 57014 is asked once more (`src/lib/supabase/ask-again-after-timeout.ts`).
- Ask Bubbles has no such view: its figures come from `google_review_goal_counts_v2` and its own stats view. In the day
  checked (to 1 Jan 2027) its slowest review read took 1.5 s with no timeout, and no chat answer since 1 Dec failed this
  way. If it ever times out, port the retry helper.
