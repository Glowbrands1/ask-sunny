# 30 Nov 2026 — Analytics: hidden accounts, collapsible "Usage by person"

Pau: "hide my name and my test", "do not add this here in the view", "make this collapsable", "do it in bubble too".

- **Ported to Ask Bubbles** in the same session: `analytics_hidden_users`, the three views restated with the same
  `where`, and the collapsible "Usage by person" section.
- Which accounts are hidden is production data in each app, inserted by email; no names in either repository.
- "make sure this is in CT": no change needed. "When Ask Sunny is used" groups days and hours with `BUSINESS_TIMEZONE`,
  which is America/Chicago in both apps (no override set in Vercel), the same zone the chart's label names.
