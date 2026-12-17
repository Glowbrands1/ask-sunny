# 17 Dec 2026 — Google reviews: Sunny's signed-in source gets its admin screen (Sunny only)

**Report.** A Kansas salon (17 Dec): Overland Park had 5 Google reviews in two weeks and Ask Sunny showed 0;
Lawrence showed 5 where Google had 11. Production showed Apify's logged-out Maps scrape had read both listings
that morning and simply was not shown the newer reviews.

**Change in Ask Sunny.** The Business Profile API source (merged in #104, off since 16 Oct) gets the admin screen
from #105 (Integrations → Google Reviews: connect, discover, confirm each salon, dry run, sync) and the public
/about and /privacy pages from #920 that Google's OAuth consent screen links to. Both PRs were replayed onto the
rebuilt `main`. Regression test: `src/lib/reviews/gbp/salon-review-gap-dec17.test.ts`.

**Ask Bubbles: not needed.** Bubbles never used Apify: its reviews have come from the signed-in Business Profile
API since #20/#32, with its own connect and admin flow, and /about and /privacy merged there in #355. On 17 Dec its
hourly sync read all 7 stores (6 complete; store 264 is one review short of Google's own total). The
Sunny-specific gap was the scraper, not shared code.
