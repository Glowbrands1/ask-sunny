# A staff-list outage reads as "not on the staff list" (Ask Bubbles only, 28 Nov 2026)

**Report (the owner's review, 28 Nov 2026, E1):** when the roster/staff read fails (an error or a timeout), the chat
tells the manager the person isn't on the staff list. It should say the staff list couldn't be checked right now.

**Ask Bubbles: fixed** in its branch `claude/blissful-lovelace-kvbnvh-e1-roster-outage` (ffc821b0d). Its agent loop
read the roster through `loadScopedRoster`, which never throws and gives an empty roster on an outage, so
`find_staff` and `propose_form` answered `not_on_roster`. It now reads the read's outcome (`loadScopedRosterResult`):
"unavailable", a throw or no answer in 8 s is `roster_failed`.

**Ask Sunny: not needed.** Sunny's loop reads `readScopedRoster` (`agent-loop/app-config.ts`), which throws on a read
error (`readAllPages`: "The employee directory could not be read."), and `rosterFor` turns the throw into
`roster_failed` ("The staff roster could not be loaded just now ... do not guess a name"). An empty roster is never
read from an outage. A read that hangs ends the turn at the loop's time limit ("I ran out of time ..."), not with a
"not on the staff list" line. Checked on `main` 97cb67008: `tools.ts` `rosterFor`, `employee-roster.ts`
`readScopedRoster`. The replay pack's `t.rosterFails()` makes `readScopedRoster` throw, which is how production fails
here (unlike the sibling's stand-in, which threw where production returned an empty roster).

Not ported, on purpose: the sibling's 8-second budget on the roster read. Here a hanging read is the same as any slow
tool (the loop's own limit); adding a budget would change a timed-out turn's reply, which no one reported.
