# Leadership Hub's ops alerts ring Ask Sunny's owner bell — Ask Sunny only

**Decision (owner, 29 Nov 2026):** Hub alerts "will only alert developer … send to sunny alerts". The Leadership Hub has
no failure bell of its own, so it signs each failure (codes and counts only) and posts it to
`POST /api/partner/hub-ops-alert` here. `lib/ops/hub-alert.ts` checks the Hub's signature (`HUB_PARTNER_SECRET`, partner
id `leadership-hub`) and a one-time nonce, then `notifyOps` rings exactly the accounts in `OPS_ALERT_EMAILS`, once a day
per failure. A Hub alert's kind always starts `hub_`, and its title "Leadership Hub:".

**Why Ask Bubbles does not get it:** the Hub sends its alerts to one place, by the owner's choice, and that place is Ask
Sunny. Bubbles keeps its own `notifyOps` for its own jobs (Ask-bubbles#1262). Nothing of Sunny's company data is involved.
