# Manager Resources hidden from everyone (28 Nov 2026)

The owner, 28 Nov 2026: "hide this to everyone since i think all inside are
placeholders" (the Manager Resources page).

**Hidden here behind one switch**, `MANAGER_RESOURCES_ENABLED` (default off,
`src/config/manager-resources.ts`): no sidebar entry, no Overview action,
`/resources` is a 404, and the agent loop has no `read_manager_resources` tool,
prompt line, rules-book line or page-registry reader. Turning it back on is the
one constant; the screen, demo data, reader and its replay case stay.

**Ask Bubbles: nothing to hide.** It never ported the page (no `/resources`
route, nav entry, permission or reader). Ported there instead: a guard test
with the owner's words (`src/config/no-manager-resources.test.ts`), the replay
case `nov28-no-manager-resources-not-offered`, and the stand-in model's
`toolNames` record.
