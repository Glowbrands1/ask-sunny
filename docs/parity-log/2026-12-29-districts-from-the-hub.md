# Districts changed from the Leadership Hub's People page (29 Dec 2026)

Madeline, 25 Dec 2026: she and Marissa change districts themselves, "without having to prompt or request a change".

**In both apps, the same code:** `src/lib/districts/{changes,store,hub.server,provider}`, the `district_*` actions on
`/api/partner/hub-users`, the `district_changes` and `woven_position_holds` tables, and the position sync leaving an account
set by hand alone. `src/lib/districts/roster.ts` is each app's own: it applies the changes to that app's roster.

**Different on purpose**

- Reports. Ask Sunny stores a district on each salon's row, so saving a move also corrects the rows of periods ending on or
  after its first day, and an import uses the saved districts. Ask Bubbles reads the district out of the report's own files
  when the report is opened, so the saved district is put on there and no stored row changes.
- Ask Bubbles has no districts until one is made. Its District Managers then read the stores of the district they run, and
  an account set to a district reads that district's stores; Ask Sunny already did both.
- The SD L10 scorecard following a moved salon is Ask Sunny only: Ask Bubbles has no per-store scorecard.

**AI can read it:** yes, through what it already reads. The reports' district names and the salons or stores a person may see
follow the saved districts. The schedule of future changes is on the Hub's admin page only.
