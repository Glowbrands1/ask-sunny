## 22 Dec 2026: chats archived after 90 days without activity

**In both apps, one pull request in each, the same code** (Ask Sunny and Ask Bubbles).

Pau: "can we do like a 90 day clean up?". Every night `/api/chat/archive/cron`
sets `archived_at` on chats with no activity for 90 days. Never `deleted_at`:
that destroys the messages. History has an "Archived chats" control that
reopens one. Each browser keeps its own copy of every chat, so the history
state now names the archived ones and the browser drops its copy, unless it
holds a message the account does not. Forms are not touched.
