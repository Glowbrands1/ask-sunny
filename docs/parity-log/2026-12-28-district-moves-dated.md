# Dated district moves; newest period by date; handed-over salons and Woven

- **Sunny-only: the moves themselves** (`src/data/district-moves.ts`) and the forms rule that reads them. Ask Bubbles has
  no district overrides, and its District Managers have a whole-company scope.
- **Ask Bubbles to check when it gets districts:** `reporting-areas.ts` picked a salon's current district by `period_id`
  (a random uuid) instead of the period's date.
