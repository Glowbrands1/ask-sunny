# 2026-12-07 — Reporting district named by area: NE Central

**Ask Sunny only. Not needed in Ask Bubbles:** the renamed district is a Sun Tan City reporting district (six STC
salons). Buff City Soap's districts come from its own data and none is affected. The mechanism
(`DISTRICT_RENAMES` in `src/lib/reporting/district-overrides.ts`) is Sunny's workbook-import correction, which
Bubbles does not have.

The workbook names each district after its DM. The NE Central district's DM left; Pau, 7 Dec 2026: "instead of
district called duga, racahel, just call it what district it is". Imports now store the area name, the roster
(`src/data/salons.ts`) says NE Central (`dist-ne-central`), and
`supabase/data-changes/20261207_ne_central_district.sql` renames the rows already stored.
