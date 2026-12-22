## 22 Dec 2026: ops alerts in Discord, and a refused database read is asked again

**In both apps, one pull request in each, the same code.**

Ask Sunny's hourly new-hire invitation run failed three times in a day: Supabase
answered one of its ten reads 401 (PGRST303) and the other nine normally.
`getSupabaseAdmin` now asks again after such a refusal (`retry-refused-fetch.ts`).

Nobody was told, because OPS_ALERT_EMAILS named a disabled account. That is now
logged, and every ops alert also posts to the Discord channel in
OPS_ALERT_DISCORD_WEBHOOK_URL, once per failure per 24 hours. Unset, nothing is
posted. Ask Bubbles has no new-hire invitation job; it gets the retry and the
Discord alert for its own jobs.
