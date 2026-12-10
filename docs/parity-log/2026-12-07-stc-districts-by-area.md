# 2026-12-07 — STC reporting districts named by area: NE Central, Omaha NE, Kansas City

**Ask Sunny only. Not needed in Ask Bubbles:** these are Sun Tan City reporting districts. Buff City Soap's districts
come from its own data and none is affected. The mechanism (`DISTRICT_RENAMES` in
`src/lib/reporting/district-overrides.ts`) is Sunny's workbook-import correction, which Bubbles does not have.

The workbook names each district after its DM. Pau, 7 Dec 2026: "instead of district called duga, racahel, just
call it what district it is", then "YES" to naming the other two by area as well, as the Leadership Hub's SD L10s
are. Imports now store the area names, the roster (`src/data/salons.ts`) uses them (`dist-ne-central`,
`dist-omaha-ne`, `dist-kansas-city`), and `supabase/data-changes/20261207_stc_districts_by_area.sql` renames the
rows already stored.
