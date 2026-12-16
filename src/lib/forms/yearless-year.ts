/**
 * ============================================================================
 * A MONTH AND DAY WITH NO YEAR, AROUND NEW YEAR (Pau, 15 Dec 2026; same file in both apps; ported from Ask Bubbles)
 * ============================================================================
 *
 * "we are approaching 2027, im concerned when they type in 2027, it would still reference as 2026". A year the manager
 * types is always kept as typed (every reader below takes it first). This file decides only the year of a date typed
 * WITHOUT one ("12/28", "Dec 28", "the 28th of December"), which the readers used to take from this calendar year:
 *
 *   - on 4 Jan 2027, "she was late on 12/28" read 12/28/2027, a day after today, so the form was not dated and the
 *     manager was asked about a future date;
 *   - on 20 Dec 2026, "follow up 1/10" or "last day 1/3" read January 2026, a year back.
 *
 * Now (no flag: a calendar fix needed before 1 Jan 2027, and the repo's default-on list is only for flags QA has
 * already turned on in production): the nearest such day, leaning back, since forms record what happened. A day more than half a year ahead is last year's; a day more than 300 days back (so at most about two
 * months ahead) is next year's. Away from New Year nothing changes: in October, "12/20" is still this December and
 * "4/10" this April. Pure.
 */
const AHEAD_DAYS = 183;
const BEHIND_DAYS = 300;
const DAY_MS = 86_400_000;

/*
 * Readers that pass 1 January only to supply a YEAR (the draft's date grounding reads the manager's dates "in the
 * form's year", `form-date-grounding.ts`) mean that calendar year, not "today is 1 January": inside `inCalendarYear`
 * a month and day takes `today`'s year as before. Synchronous, so nothing else runs inside it.
 */
let calendarYearReads = 0;

/** `read()` with a month and day alone taking `today`'s calendar year. */
export function inCalendarYear<T>(read: () => T): T {
  calendarYearReads += 1;
  try {
    return read();
  } finally {
    calendarYearReads -= 1;
  }
}

function isoOf(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1) return null;
  if (day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function dayNumber(iso: string): number {
  return Date.parse(`${iso}T00:00:00Z`) / DAY_MS;
}

/** The year for a `month`/`day` typed with no year, read on `today` (`YYYY-MM-DD`); NaN when `today` is not a date. */
export function yearForMonthDay(month: number, day: number, today: string): number {
  const year = Number(/^(\d{4})-\d{2}-\d{2}$/.exec(today ?? "")?.[1]);
  if (!Number.isFinite(year) || calendarYearReads > 0) return year;
  // 29 February is read in the nearest year that has one only if this year's would be; otherwise this year's rule.
  const thisYear = isoOf(year, month, day) ?? isoOf(year, month, Math.min(day, 28));
  if (!thisYear) return year;
  const offset = dayNumber(thisYear) - dayNumber(today);
  if (offset > AHEAD_DAYS) return year - 1;
  if (offset < -BEHIND_DAYS) return year + 1;
  return year;
}
