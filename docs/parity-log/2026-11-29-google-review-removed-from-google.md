# A review Google removed is marked and left out of every count — ported from Ask Bubbles' mechanism

**Report (owner, 29 Nov 2026):** about thirty 5-star reviews Google removed after 20 Nov were still in Sunny's salon
totals, ratings and the chat: "the 30 deleted review should be taken out of Sunny's count so the numbers match Google".

**Ask Bubbles already has this:** `google_reviews.removed_at` (20261013001000_google_reviews.sql), set by its Business
Profile sync when a review is no longer returned and cleared when it is. Ported as a mechanism to Sunny's Apify sync:
`removed_from_google_at` (20261129002000), every review view filtered, and `lib/reviews/apify/removed.ts` marking
and restoring after each run, with a cap of 40 a run. Nothing of Bubbles' data or wording is copied.

Nothing to port back: Bubbles' mechanism is the original.
