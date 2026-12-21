import { monthClosesAt } from "./close-buffer";
import { GOOGLE_REVIEWS_TIMEZONE } from "./timezone";

const CENTRAL_MONTH = new Intl.DateTimeFormat("en-CA", { timeZone: GOOGLE_REVIEWS_TIMEZONE, year: "numeric", month: "2-digit" });

/** The Central `yyyy-mm` an instant falls in (as `monthly-progress.ts`'s `centralMonthOf`; kept here so neither imports the other). */
function centralMonthOf(instant: string): string {
  return CENTRAL_MONTH.format(new Date(instant)).slice(0, 7);
}

/**
 * ============================================================================
 * A CLOSED MONTH'S FIGURE SAYS WHAT GOOGLE REMOVED AFTER IT ENDED (10 Dec 2026)
 * ============================================================================
 *
 * Two District Managers said the Ask Sunny screenshot showed every salon at 10+ Google reviews for November; the
 * Regional Director said several finished below the minimum. Both had read the app, on different days: the monthly
 * figures read `google_reviews_enriched`, which leaves out a review Google removed (migration 20261129002000), so a
 * removal found on 5 Dec took November down from 12 to 6 with nothing on the screen to say so.
 *
 * With GOOGLE_REVIEWS_CLOSED_MONTH_CHANGES_ENABLED on, each CLOSED month shown also carries, per salon,
 * `removedAfterClose`: the reviews COUNTED in that month (the month figure's own rule: a reporting period, never
 * history; qualifying 3–5★; placed by `counted_at` in Central) that a run later marked `removed_from_google_at` AFTER
 * the month ended (Central). The month figure itself is unchanged: it is after Google's removals, as Google shows it.
 *
 * WITHOUT A MIGRATION. The view hides removed rows, so their `counted_at` is worked out here from the table's own
 * columns, by the view's rule (`countedAtOf`, held to the view's SQL by `closed-month-changes.test.ts`).
 *
 * A month shown before the salon counted (its figure is the reviews Google dates to it, `beforeCounting`) and the
 * current, open month carry 0: neither is a closed month counted by this rule.
 *
 * Pure: no database, no secret. `loadRemovedAfterCloseRows` (queries.ts) hands it rows.
 */

/** A removed review's columns from `google_reviews`, as `loadRemovedAfterCloseRows` reads them. */
export interface RemovedReviewSource {
  id: string;
  store_code: string;
  reporting_period_id: string | null;
  reporting_assignment_status: string | null;
  google_absolute_date: string | null;
  first_seen_at: string | null;
  removed_from_google_at: string | null;
}

/** A counted review Google removed: when it counted, and when a run found it gone. */
export interface RemovedCountedRow {
  id: string;
  store_code: string;
  counted_at: string;
  removed_from_google_at: string;
}

/**
 * `google_reviews_enriched.counted_at`, from the table's columns:
 *   case when reporting_period_id is null then null
 *        when reporting_assignment_status = 'posted_date' then google_absolute_date
 *        else first_seen_at end
 */
export function countedAtOf(row: Pick<RemovedReviewSource, "reporting_period_id" | "reporting_assignment_status" | "google_absolute_date" | "first_seen_at">): string | null {
  if (row.reporting_period_id === null) return null;
  if (row.reporting_assignment_status === "posted_date") return row.google_absolute_date;
  return row.first_seen_at;
}

/** The removed rows that counted somewhere, with their `counted_at`. A row with none, or never removed, is left out. */
export function removedCountedRows(rows: readonly RemovedReviewSource[]): RemovedCountedRow[] {
  const out: RemovedCountedRow[] = [];
  for (const row of rows) {
    const countedAt = countedAtOf(row);
    if (countedAt === null || row.removed_from_google_at === null) continue;
    out.push({ id: row.id, store_code: row.store_code, counted_at: countedAt, removed_from_google_at: row.removed_from_google_at });
  }
  return out;
}

/**
 * Per store code, per month of `months` (`yyyy-mm`, oldest first): the reviews counted in that month that Google
 * removed after it ended. The current month, and any month a store's `beforeCounting` marks, stay 0. Rows are
 * de-duplicated on the review id; a row outside the months, or of a store not asked for, is ignored.
 */
export function removedAfterCloseByStore(
  rows: readonly RemovedCountedRow[],
  storeCodes: readonly string[],
  months: readonly string[],
  currentMonth: string,
  beforeCounting: ReadonlyMap<string, readonly boolean[]> = new Map(),
  /**
   * GOOGLE_REVIEWS_CLOSE_BUFFER_ENABLED only (`close-buffer.ts`): the buffer's days. A removal then counts only at or
   * after the month's closing instant (00:00 Central on the 1st plus the days); one inside the buffer simply lowered
   * the figure before it was final. Absent: after the month ended, as before.
   */
  closeBufferDays?: number,
): Map<string, number[]> {
  const index = new Map(months.map((month, position) => [month, position]));
  const out = new Map(storeCodes.map((code) => [code, months.map(() => 0)]));
  for (const row of new Map(rows.map((entry) => [entry.id, entry])).values()) {
    const perMonth = out.get(row.store_code);
    const month = centralMonthOf(row.counted_at);
    const position = index.get(month);
    if (!perMonth || position === undefined || month >= currentMonth) continue;
    if (beforeCounting.get(row.store_code)?.[position]) continue;
    const afterClose =
      closeBufferDays === undefined
        ? centralMonthOf(row.removed_from_google_at) > month
        : Date.parse(row.removed_from_google_at) >= Date.parse(monthClosesAt(month, closeBufferDays));
    if (afterClose) perMonth[position] += 1;
  }
  return out;
}

/** "Nov 30": the last day of a `yyyy-mm` month, as the page and the chat name it. */
export function monthEndLabel(month: string): string {
  const year = Number(month.slice(0, 4));
  const monthIndex = Number(month.slice(5, 7));
  const last = new Date(Date.UTC(year, monthIndex, 0));
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(last);
}
