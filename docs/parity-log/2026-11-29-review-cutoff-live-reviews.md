# The Apify review cutoff counts only reviews Google still shows — Ask Sunny only

**Report (audit, 29 Nov 2026):** since 22 Nov every daily Google review sync ended `partial`, with salons 147, 148
and (from 26 Nov) 231 returning nothing. On 20 Nov about thirty reviews arrived in bursts seconds apart across salons,
and Google removed them within days. We still hold them, so the incremental cutoff (the oldest "newest review held",
less 6 h) sat after every review those salons still show. Nothing a manager should see was lost, but the run looked
broken and the salons' newest held reviews were ones Google no longer shows.

**Fix:** `withLiveLatest` / `readNewestLivePublished` (`lib/reviews/apify/sync.ts`): the cutoff is taken from each
salon's newest review seen by a run in the last 3 days; a salon with none sends no cutoff, so one run re-reads it.

**Why Ask Bubbles does not get it:** Bubbles reads its reviews through Google's Business Profile API
(`lib/google-reviews/sync.ts`), which reads each store's reviews in full every run and has its own removal guard. It has
no Apify sync and no incremental cutoff.
