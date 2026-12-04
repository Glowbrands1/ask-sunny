# 4 Dec 2026 — Class inbox webhooks stay on Ask Sunny

Sun Tan City managers learning n8n hand in an Ask Sunny login email and a
webhook that emails them when header `x-class-secret` matches the class
secret. Ask Sunny posts a new bell (`app_notifications`) to that student's
own URL. The switch, the secret, and the email-to-URL map are env vars
(`CLASS_INBOX_WEBHOOKS_ENABLED`, `CLASS_INBOX_WEBHOOK_SECRET`,
`CLASS_INBOX_WEBHOOKS`), off by default. No migration.

**Why Ask Bubbles does not get it:** the class is Ask Sunny accounts and
Ask Sunny links (`https://ask-sunny.vercel.app`). Bubbles has no such class.
Copying the mechanism would still need Buff City Soap accounts and webhooks
that nobody handed in, and would point links at the wrong app. Nothing of
Sunny's company data is in the change. Port it only if Bubbles runs the
same class, and then with Bubbles' own origin — not these URLs.
