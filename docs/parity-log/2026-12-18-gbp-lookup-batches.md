# 18 Dec 2026 — Business Profile sync looks up newly filed reviews in batches

**Ask Sunny only.** The lookup after filing put every new review id in one
request URL; the first live backfill failed at 231 (450 new) and 409 (394 new).
Ask Bubbles has no Business Profile API sync, so there is nothing to port.
