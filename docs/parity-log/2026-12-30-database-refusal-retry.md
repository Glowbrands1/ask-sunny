# One database request refused by mistake is asked again (30 Dec 2026)

The same change is made in Ask Bubbles, in one pull request each. `src/lib/supabase/retry-fetch.ts` is the same mechanism in both.

- Ask Sunny's hourly new-hire invitation run failed 18 times in 72 because one of its parallel reads got 401 PGRST303.
- Ask Bubbles had no such refusal in the day checked; its server client is the same, so it is covered too.
