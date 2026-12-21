import { googleReviewsDayStartUtc } from "./timezone";

/**
 * ============================================================================
 * MONTH-END CLOSE BUFFER: A MONTH IS "CLOSING" FOR ITS FIRST DAYS (Dec 2026)
 * ============================================================================
 *
 * Managers asked (11 and 18 Dec 2026) for "a 1–2 day buffer / month-end close sync" on Google Reviews. A month closed
 * at 00:00 Central on the 1st; on 10 Dec District Managers saw November at 10+ for salons that finished below 10,
 * because Google removed reviews after the month ended and the figure dropped later.
 *
 * With GOOGLE_REVIEWS_CLOSE_BUFFER_ENABLED on, for the first N days of a month (Central;
 * GOOGLE_REVIEWS_CLOSE_BUFFER_DAYS, default 2, 1–3) the month before is CLOSING, not final:
 *
 *   - The closing instant is 00:00 Central on the 1st plus N days (November with 2 days: 00:00 Central, 3 Dec).
 *     The month table, the leaderboard's single-month period and the chat label it "Closing — final on Dec 3", and
 *     the AI is told the figure can still change.
 *   - It becomes FINAL only once a complete read of every Business Profile listing has run at or after the closing
 *     instant (`closingSyncCovered`): a review Google removed before then is then marked out of the figure. Until
 *     then it stays closing, "final once the closing sync runs".
 *   - "Removed by Google after <month end>" (removedAfterClose) counts only removals at or after the closing
 *     instant: a removal inside the buffer simply lowers the figure, as the month was not final yet.
 *
 * Pure: no database, no clock. `close-buffer-read.ts` hands it the runs and the time.
 */

export const CLOSE_BUFFER_DAYS_ENV = "GOOGLE_REVIEWS_CLOSE_BUFFER_DAYS";
export const CLOSE_BUFFER_DAYS_DEFAULT = 2;
export const CLOSE_BUFFER_DAYS_MIN = 1;
export const CLOSE_BUFFER_DAYS_MAX = 3;

/** The buffer's length in days: a whole number 1–3; anything else (unset, malformed, out of bounds) is the default 2. */
export function closeBufferDays(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return CLOSE_BUFFER_DAYS_DEFAULT;
  const parsed = Number(raw.trim());
  if (!Number.isInteger(parsed) || parsed < CLOSE_BUFFER_DAYS_MIN || parsed > CLOSE_BUFFER_DAYS_MAX) return CLOSE_BUFFER_DAYS_DEFAULT;
  return parsed;
}

/** `yyyy-mm` of the month after `month`. December → the January after. */
export function nextMonthKey(month: string): string {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7));
  return index === 12 ? `${year + 1}-01` : `${year}-${String(index + 1).padStart(2, "0")}`;
}

/** `yyyy-mm` of the month before `month`. January → the December before. */
export function previousMonthKey(month: string): string {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7));
  return index === 1 ? `${year - 1}-12` : `${year}-${String(index - 1).padStart(2, "0")}`;
}

/** The Central calendar day on which `month` becomes final: the 1st of the next month plus `days` (`yyyy-mm-dd`). */
export function closeFinalOnDay(month: string, days: number): string {
  return `${nextMonthKey(month)}-${String(1 + days).padStart(2, "0")}`;
}

/** The closing instant of `month`, as ISO: 00:00 Central on `closeFinalOnDay`. Daylight saving is the zone's own. */
export function monthClosesAt(month: string, days: number): string {
  return googleReviewsDayStartUtc(closeFinalOnDay(month, days));
}

/** "Dec 3": a `yyyy-mm-dd` day as the page and the chat name it. */
export function closeDayLabel(day: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
}

/** What a listing read in a run looked like, from the run's counts-only summary. */
export interface CloseSyncRunLocation {
  storeCode: string;
  status: string;
  /** Every page read and Google's own total not larger than what was read. */
  complete: boolean;
  /**
   * The read found reviews Google no longer shows but marked none removed (`removalPlan`'s cap, `refused`): the
   * month's figure may still count them, so the read does not close the month (Codex review, 21 Dec 2026).
   */
  removalsRefused?: boolean;
}

/** A sync run, as the close buffer reads it. */
export interface CloseSyncRun {
  startedAt: string;
  /** Only a live run marks removed reviews; a dry run writes nothing. */
  mode: string;
  locations: readonly CloseSyncRunLocation[];
}

/**
 * Whether a complete read of every listing has run at or after `closesAt`. Runs are put together: a listing counts
 * once any live run that started at or after the instant read it completely without error (a run the time budget cut
 * short is finished by the next one). `missing` names the listings still to read, in the order given.
 * No listing to read at all is not covered: nothing has confirmed the figures.
 */
export function closingSyncCovered(
  closesAt: string,
  runs: readonly CloseSyncRun[],
  listings: readonly string[],
): { covered: boolean; missing: string[] } {
  const from = Date.parse(closesAt);
  const read = new Set<string>();
  for (const run of runs) {
    if (run.mode !== "live" || !(Date.parse(run.startedAt) >= from)) continue;
    for (const location of run.locations) {
      if (location.status === "ok" && location.complete && location.removalsRefused !== true) read.add(location.storeCode);
    }
  }
  const missing = listings.filter((code) => !read.has(code));
  return { covered: listings.length > 0 && missing.length === 0, missing };
}

/** The month the buffer is about, while it is not final. */
export interface ClosingMonth {
  /** `yyyy-mm`: the month before the current one. */
  month: string;
  /** `yyyy-mm-dd`, Central: the day it becomes final (00:00), once the closing sync has run. */
  finalOn: string;
  /** ISO: 00:00 Central on `finalOn`. */
  closesAt: string;
  /** `closing`: inside the buffer. `awaiting_sync`: past it, but no complete read of every listing has run since. */
  state: "closing" | "awaiting_sync";
}

/**
 * GOOGLE_REVIEWS_CLOSE_BUFFER_ENABLED only: what the page, the chat block and the loop's read_reviews pass to
 * `monthlyProgress` (`close-buffer-read.ts`). Absent with the flag off.
 */
export interface CloseBuffer {
  days: number;
  /** The month before today's while it is not final; null once its closing sync has run. */
  closing: ClosingMonth | null;
}

/**
 * The month before `today`'s, while it is not final; null once it is. Inside the buffer (before the closing instant)
 * it is `closing` whatever the runs say. After it, it is final once `closingSyncCovered`, else `awaiting_sync`.
 * `covered` is asked only after the instant, so the caller reads the runs only then.
 */
export function closingMonthOf(input: {
  /** `yyyy-mm-dd`, Central. */
  today: string;
  now: number;
  days: number;
  covered: (closesAt: string) => boolean;
}): ClosingMonth | null {
  const month = previousMonthKey(input.today.slice(0, 7));
  const finalOn = closeFinalOnDay(month, input.days);
  const closesAt = monthClosesAt(month, input.days);
  if (input.now < Date.parse(closesAt)) return { month, finalOn, closesAt, state: "closing" };
  return input.covered(closesAt) ? null : { month, finalOn, closesAt, state: "awaiting_sync" };
}

/** "Closing — final on Dec 3", or "Closing — final once the closing sync runs" past the buffer. */
export function closingLabel(closing: Pick<ClosingMonth, "finalOn" | "state">): string {
  return closing.state === "closing"
    ? `Closing — final on ${closeDayLabel(closing.finalOn)}`
    : "Closing — final once the closing sync runs";
}

/** The line the chat and the loop give the model with a closing month's figure. */
export function closingNote(closing: ClosingMonth, monthName: string): string {
  const when =
    closing.state === "closing"
      ? `It becomes final on ${closeDayLabel(closing.finalOn)} (00:00 Central), once the closing sync has read every listing.`
      : `Its closing day (${closeDayLabel(closing.finalOn)}) has passed, but the closing sync has not yet read every listing: it becomes final once that sync runs.`;
  return `${monthName} is CLOSING, not final (${closingLabel(closing)}). ${when} Until then its figure can still change (Google can still remove a review counted in it); say so when giving it, and never call it final.`;
}

/**
 * The cron's scope with the buffer on (Sunny's Business Profile sync): while the closing month waits for its closing
 * sync, a run outside the daily full read reads every page of the listings not yet read since the closing instant.
 * Otherwise (flag off, no live backfill allowed, inside the buffer, already final, or the full-read hour) the scope is
 * the routine one and every listing is read.
 */
export function closingSyncScope(input: {
  baseScope: "incremental" | "backfill";
  enabled: boolean;
  backfillAllowed: boolean;
  closing: ClosingMonth | null;
  missing: readonly string[];
}): { scope: "incremental" | "backfill"; storeCodes?: string[] } {
  if (
    !input.enabled ||
    !input.backfillAllowed ||
    input.baseScope === "backfill" ||
    input.closing?.state !== "awaiting_sync" ||
    input.missing.length === 0
  ) {
    return { scope: input.baseScope };
  }
  return { scope: "backfill", storeCodes: [...input.missing] };
}
