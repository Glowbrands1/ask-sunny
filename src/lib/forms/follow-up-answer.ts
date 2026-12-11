import { shiftDays } from "@/lib/business-date";
import { datesInText } from "@/lib/forms/form-date-answer";
import { withYearlessDatesWritten } from "@/lib/forms/late-open";

/**
 * ============================================================================
 * THE FOLLOW-UP DATE THE MANAGER GAVE (port from the sibling app: a manager's Corrective Action chat, 10–11 Dec 2026; FOLLOW_UP_ANSWER_KEEPS_CREATE_ENABLED)
 * ============================================================================
 *
 * The card asked "Follow-up date: not set — enter Tamsin's next scheduled shift." and the manager answered "her next
 * shift is sunday dec 13, payroll deduct does not apply". Dec 13 is the follow-up date she was asked for, not a day of the
 * incident. Two readings, neither a list of words:
 *
 *   - the model reads what the turn means and passes follow_up_date with the manager's own words for it; the date is kept
 *     only when those words name that day (its calendar date, or the name of its weekday within the coming week);
 *   - from the context alone: the card on screen asked for the follow-up date, and the answer names exactly one day, after
 *     today. An incident has already happened, so a day after today in that answer can only be the follow-up's.
 *
 * Neither invents a date: with no day in the manager's words there is no follow-up date, and the card still asks.
 * Pure and browser-safe.
 */

/** How far ahead a follow-up date may be. */
export const FOLLOW_UP_AHEAD_DAYS = 120;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The days these words name, as ISO dates (a date written without a year is read forward, as follow-up dates are). */
function daysNamed(text: string, today: string): string[] {
  return [...new Set(datesInText(withYearlessDatesWritten(text ?? "", today), today).map((found) => found.iso))];
}

function inWindow(iso: string, today: string): boolean {
  return ISO_DATE.test(iso) && iso >= today && iso <= shiftDays(today, FOLLOW_UP_AHEAD_DAYS);
}

/** "Sunday": the name of this date's weekday, as the calendar spells it. */
function weekdayName(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
}

/**
 * The model's follow_up_date, kept only when the manager's quoted words name that day: its calendar date ("dec 13",
 * "12/13/26"), or, with no date in them, its weekday's name for a day within the coming week ("sunday"). Today up to
 * FOLLOW_UP_AHEAD_DAYS ahead. Null otherwise: never a date the words do not give.
 */
export function followUpDateFromQuote(date: string, quote: string, today: string): string | null {
  const iso = (date ?? "").trim();
  if (!inWindow(iso, today) || !(quote ?? "").trim()) return null;
  const named = daysNamed(quote, today);
  if (named.length > 0) return named.includes(iso) ? iso : null;
  const name = weekdayName(iso);
  const said = new RegExp(`\\b${name}\\b`, "i").test(quote) || new RegExp(`\\b${name.slice(0, 3)}\\b`, "i").test(quote);
  return said && iso < shiftDays(today, 7) ? iso : null;
}

/**
 * The answer to the card's follow-up question, read from the context: exactly one day named in the answer, and it is after
 * today. Null when the answer names no day, several, or a day that could be the incident's (today or before).
 */
export function followUpAnsweredFromContext(answer: string, today: string): string | null {
  const named = daysNamed(answer, today);
  if (named.length !== 1) return null;
  const only = named[0]!;
  return only > today && inWindow(only, today) ? only : null;
}

/** "12/13": the month and day of an ISO date, as the incident-date reader keys a day. */
export function monthDayKey(iso: string): string {
  const [, month, day] = iso.split("-");
  return `${Number(month)}/${Number(day)}`;
}
