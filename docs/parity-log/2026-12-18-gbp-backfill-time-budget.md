# 18 Dec 2026 — Business Profile backfill fits in Vercel's 300 seconds

**Ask Sunny only.** The 9:21 AM PHT live backfill timed out and stayed
"running": closing needs-review items made one request per linked review
(about 4,900). Now it reads the open items in batches and writes only those,
and a run stops starting salons after 200 seconds (the rest are reported as
skipped). Ask Bubbles has no Business Profile API sync, so there is nothing to port.
