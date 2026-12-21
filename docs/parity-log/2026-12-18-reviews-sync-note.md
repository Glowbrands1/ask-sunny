# 18 Dec 2026 — Google Reviews page says when its numbers update

**Ported to Ask Bubbles** (correction, 21 Dec 2026: this entry first said Ask
Bubbles had no Business Profile sync and nothing to port; it has one, the
signed-in Business Profile API sync, hourly). A red note above the month goal
gives the sync schedule (hourly at :45 here), and the chat's Google reviews
block carries the same words. Ask Bubbles shows its own schedule (its cron runs
hourly at :23) and its own last sync time.

Same batch, also ported to Ask Bubbles in the same port batch (branch
`wt/reviews-ui`): the month-by-month table's coloured figures and "N removed"
markers, its "Show totals" By week / By month picklist (the chat gets the same
week figures; Ask Bubbles' weeks are its own Monday–Sunday weeks, not Sunday–
Saturday), and "N removed by Google" in the store leaderboard. "Historical —
not yet counted" was renamed "Older reviews — not in the weekly count" here;
Ask Bubbles' tile of the same kind was removed instead (see
`2026-12-18-reviews-current-highlight.md`).
