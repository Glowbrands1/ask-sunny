import { explicitFormDate } from "./form-date-answer";
import { saidFormDate } from "./form-date-said";

/**
 * THE DATE ON AN EPP (Pau, 25 Dec 2026): the day it is written, unless the manager gives a date for the form itself ("date
 * the form 12/20", "make the date 12/20"). A training plan's start date stays in the plan: an EPP written on 23 Dec 2026
 * was dated 01/04/2027, the day the training starts (production chat, 24 Dec 2026).
 *
 * Any other named date ("start date is 1/4", "her training date should be 1/4") is a detail of the plan, so the word before
 * "date" is read: only the form's own date ("the date", "form date") counts. Null: the day it is written.
 */
const ANOTHER_DATE = /(?<![\p{L}'’-])(?!(?:the|this|that|its|form|form['’]s|make|set|change|put|update|switch|fix|correct|move|please|and|but|so|just|then)\s)[\p{L}'’-]+\s+date\b/giu;

export function eppFormDate(text: string, today: string): string | null {
  const own = text.replace(ANOTHER_DATE, (words) => words.replace(/date$/i, "day"));
  return saidFormDate(own, today) ?? explicitFormDate(own, today);
}

/** Every EPP, the DMIT ones included. */
export const isEppForm = (template: { readonly layoutFamily?: string | null }): boolean =>
  template.layoutFamily === "epp" || template.layoutFamily === "dmit_epp";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DATED = /\b(?:(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})|(\d{1,2})\/(\d{1,2})\/(\d{4}))\b/gi;

/**
 * A YEAR THE MANAGER NEVER TYPED NEVER PUTS A PLAN'S DATE IN THE PAST (live QA, 26 Dec 2026): "start date january 4th", said
 * in December 2026, was written on an EPP as "January 4, 2026" in one run of three. Such a year comes off, leaving the
 * date as the manager gave it, and `dates` says the next such day so the model can write that one. A year the manager
 * typed, or one that makes the date today or later, stays. Reads the model's text; from the manager's, only the years.
 */
export function withoutPastYearNotSaid(account: string, managerWords: string, today: string): { text: string; dates: { said: string; next: string }[] } {
  const dates: { said: string; next: string }[] = [];
  const text = account.replace(DATED, (whole: string, name?: string, day?: string, year?: string, m?: string, d?: string, y?: string) => {
    const month = name ? MONTHS.findIndex((full) => full.startsWith(name.toLowerCase().slice(0, 3))) + 1 : Number(m);
    const monthDay = `${String(month).padStart(2, "0")}-${String(Number(day ?? d)).padStart(2, "0")}`;
    const written = (year ?? y)!;
    if (`${written}-${monthDay}` >= today || new RegExp(`(?:\\b${written}|[/-]${written.slice(2)})\\b`).test(managerWords)) return whole;
    const said = whole.replace(/,? \d{4}$|\/\d{4}$/, "");
    const thisYear = Number(today.slice(0, 4));
    dates.push({ said, next: `${`${thisYear}-${monthDay}` >= today ? thisYear : thisYear + 1}-${monthDay}` });
    return said;
  });
  return { text, dates };
}
