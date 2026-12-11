import { envFlag } from "@/lib/config/chat-quality-flags";

/**
 * ============================================================================
 * MSB CA: "FOR THE MONTH OF ___ AND YEAR ___" (HR, 9 Dec 2026; MSB_MONTH_YEAR_ASKED_ENABLED, default off)
 * ============================================================================
 *
 * HR, in the 9 Dec 2026 meeting "Bubbles and Sunny form updates", after the 4 Dec ruling that Observed names the
 * month before the form's date:
 *   "And then the only other thing on the must-see behavior, when they describe the offense, They always need to put in
 *   for the month of blank and the year. So we know what What the timeframe was for this measured performance. So
 *   Instead of relying on our team to always fill it in, if the template for the must-see behavior CA would always start
 *   with Like a blank. You know, for the month of blank and year blank. Does that make sense?"
 *
 * With the flag on, an MSB CA's Observed line always starts "For the month of ___ and year ___," and the blanks are
 * filled only from what the manager said or typed, never worked out from the form's date:
 *   - the chat reads the month and year from the manager's words ("for the month of October", "November 2026",
 *     "year 2026") and otherwise asks for them, first, in ask_exactly;
 *   - the AI's draft never fills them: whatever month it wrote is replaced by the manager's, or by the blanks;
 *   - the form's Observed line keeps the blanks for the manager to type over;
 *   - Finalize (and sending for approval) is refused while the month or the year is still blank.
 *
 * Off, the 4 Dec behaviour is unchanged: "Observed: For <the month before the form's date YYYY>, …".
 * Sun Tan City only: Ask Bubbles has no MSB CA (docs/parity-log/2026-12-11-msb-month-year-blank.md).
 */
export const MSB_MONTH_YEAR_FLAG = "MSB_MONTH_YEAR_ASKED_ENABLED";

export function msbMonthYearAskedEnabled(): boolean {
  return envFlag(MSB_MONTH_YEAR_FLAG);
}

/** What the form prints in place of a month or a year nobody has given yet. */
export const MONTH_YEAR_BLANK = "___";

/** The still-needed key the chat's question uses (not a field on the form: the month and year live on Observed). */
export const MSB_MONTH_YEAR_KEY = "msb_month_year";

export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

export interface MsbMonthYear {
  /** A month name ("November"), or null while blank. */
  readonly month: string | null;
  /** Four digits ("2026"), or null while blank. */
  readonly year: string | null;
}

export const NO_MONTH_YEAR: MsbMonthYear = { month: null, year: null };

const MONTH_WORD = String.raw`(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)`;

/** "oct", "October", "sept." → "October" / "September"; anything else null. */
export function monthName(word: string | null | undefined): string | null {
  const text = (word ?? "").trim().replace(/\.$/, "").toLowerCase();
  if (text.length < 3) return null;
  const found = MONTH_NAMES.find((name) => {
    const lower = name.toLowerCase();
    if (lower === text) return true;
    if (text === "sept") return lower === "september";
    return text.length === 3 && lower.startsWith(text);
  });
  return found ?? null;
}

function yearOf(text: string | null | undefined): string | null {
  const digits = (text ?? "").trim();
  if (!/^\d{4}$/.test(digits)) return null;
  const year = Number(digits);
  return year >= 2000 && year <= 2099 ? digits : null;
}

export function monthYearComplete(value: MsbMonthYear | null | undefined): boolean {
  return !!value && value.month !== null && value.year !== null;
}

/** The first given month and the first given year, in the order the sources are passed. */
export function firstMonthYear(...sources: readonly (MsbMonthYear | null | undefined)[]): MsbMonthYear {
  let month: string | null = null;
  let year: string | null = null;
  for (const source of sources) {
    if (!source) continue;
    month ??= source.month;
    year ??= source.year;
  }
  return { month, year };
}

/** "For the month of November and year 2026", with "___" for whatever is still blank. */
export function monthYearOpening(value: MsbMonthYear): string {
  return `For the month of ${value.month ?? MONTH_YEAR_BLANK} and year ${value.year ?? MONTH_YEAR_BLANK}`;
}

/**
 * The opening of an Observed body, if it has one: "For the month of <M> and year <Y>," (blanks read as null), or the
 * 4 Dec sentence's "For November 2026,". `rest` is the text after it. Null when the body opens with neither.
 */
export function readMonthYearOpening(body: string): { value: MsbMonthYear; rest: string } | null {
  const text = body.trim();
  const asked = /^For the month of\s+(.*?)\s+and\s+(?:the\s+)?year\s+(?:of\s+)?(\S*?)\s*(?:,|\.(?=\s|$)|$)\s*/i.exec(text);
  if (asked) {
    return {
      value: { month: monthName(asked[1]), year: yearOf(asked[2]) },
      rest: text.slice(asked[0].length).trim(),
    };
  }
  const dated = new RegExp(String.raw`^For\s+(${MONTH_WORD})\.?,?\s+(\d{4})\s*,\s*`, "i").exec(text);
  if (dated) {
    return { value: { month: monthName(dated[1]), year: yearOf(dated[2]) }, rest: text.slice(dated[0].length).trim() };
  }
  return null;
}

/**
 * The month and year in the manager's own words: "for the month of October", "underperformance in October 2026",
 * "November 2026" (an answer on its own), "year 2026", "2026". Lines about coachings or signed dates are not read
 * ("coaching signed November 3, 2026" names when a coaching was signed, not the measured month). The last mention wins:
 * a later answer corrects an earlier one. Nothing is ever worked out from a date.
 */
export function monthYearFromManagerWords(text: string | null | undefined): MsbMonthYear {
  let month: string | null = null;
  let year: string | null = null;
  const lines = (text ?? "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !/\bsigned\b|\bcoach/i.test(line));
  for (const line of lines) {
    const mentions: { at: number; month?: string | null; year?: string | null }[] = [];
    // "month of October", "month of October 2026", "month of ___ and year 2026"
    for (const found of line.matchAll(new RegExp(String.raw`\bmonth\s+of\s+(${MONTH_WORD})\b\.?(?:,?\s+(\d{4})\b)?`, "gi"))) {
      mentions.push({ at: found.index ?? 0, month: monthName(found[1]), year: yearOf(found[2]) });
    }
    // "October 2026", "Oct. 2026", "November, 2026" (never "November 3, 2026": the year must follow the month)
    for (const found of line.matchAll(new RegExp(String.raw`\b(${MONTH_WORD})\b\.?,?\s+(\d{4})\b`, "gi"))) {
      mentions.push({ at: found.index ?? 0, month: monthName(found[1]), year: yearOf(found[2]) });
    }
    // "for October", "in October", "during October": not a day ("in October 3"), and not a person ("for June Harlow")
    for (const found of line.matchAll(new RegExp(String.raw`\b(?:for|in|during)\s+(${MONTH_WORD})\b\.?(?!\s*\d)`, "gi"))) {
      const after = line.slice((found.index ?? 0) + found[0].length);
      if (/^\s+\p{Lu}/u.test(after)) continue;
      mentions.push({ at: found.index ?? 0, month: monthName(found[1]) });
    }
    // "year 2026", "year of 2026", "the year is 2026"
    for (const found of line.matchAll(/\byear\s+(?:is\s+|of\s+|was\s+)?(\d{4})\b/gi)) {
      mentions.push({ at: found.index ?? 0, year: yearOf(found[1]) });
    }
    // An answer on its own: "October", "Oct.", "2026", "October 2026" is above.
    const alone = new RegExp(String.raw`^(${MONTH_WORD})\.?$`, "i").exec(line);
    if (alone) mentions.push({ at: 0, month: monthName(alone[1]) });
    const bareYear = /^(\d{4})\.?$/.exec(line);
    if (bareYear) mentions.push({ at: 0, year: yearOf(bareYear[1]) });

    for (const mention of mentions.sort((a, b) => a.at - b.at)) {
      if (mention.month) month = mention.month;
      if (mention.year) year = mention.year;
    }
  }
  return { month, year };
}

/** The one question for what is still blank, or null when both are given. */
export function monthYearQuestion(value: MsbMonthYear): string | null {
  if (value.month && value.year) return null;
  if (value.month) return `The year for ${value.month} (for the month of ${value.month} and year ___).`;
  if (value.year) return `The month in ${value.year} these scores are for (for the month of ___ and year ${value.year}).`;
  return "The month and year these scores are for (for the month of ___ and year ___).";
}
