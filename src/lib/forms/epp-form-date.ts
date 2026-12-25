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
