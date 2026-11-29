import { monthDayToIso, readDates } from "./dates";

/**
 * ============================================================================
 * THE DAY THE COACHING WAS HELD (COACHING_HELD_DATE_ENABLED; the owner, 29 Nov 2026)
 * ============================================================================
 *
 * On a Coaching Form the day the coaching was held is the form's date. The old chat read it with `heldCoachingDates`
 * (`forms/form-date-answer.ts`), whose date reader misses the dash style QA typed ("i coached her on 10-16"); the loop
 * reads every date style (`dates.ts`), so the same words are read here with the loop's reader: a date in a clause where
 * the manager says they held the coaching ("i coached her on 10-16", "we met with her on 10/16", "had a coaching
 * session with him 10/16"), and not one marked as an earlier step ("previously", "already", "last time"). Days after
 * `today` are never listed. Oldest first, each day once, as ISO dates.
 */

/** Words right before a date that say the manager held the coaching: "i coached her on", "we had a coaching with him on". */
const HELD_BEFORE =
  /\b(?:i|we)\s+(?:(?:verbally|formally|also|then|just|finally)\s+)?(?:coached|counsel(?:ed|led)|(?:had|held|did)\s+(?:a\s+|the\s+)?(?:coaching(?:\s+(?:conversation|session|talk|meeting))?|talk|conversation|sit[- ]?down)\s+with|sat down with|met with|talked (?:to|with)|spoke (?:to|with))\s+(?:her|him|them|the employee|[a-z][\w'’-]*(?:\s+[a-z][\w'’-]*)?)\b[^.;\n]{0,30}$/i;
const EARLIER = /\b(?:previous(?:ly)?|prior|earlier|already|before|last time)\b/i;

export function coachingHeldDates(text: string, today: string): string[] {
  const held = new Set<string>();
  for (const date of readDates(text)) {
    const before = text.slice(0, date.index);
    const clause = before.slice(Math.max(before.search(/[^.;\n]*$/), 0));
    if (!HELD_BEFORE.test(before) || EARLIER.test(clause)) continue;
    const iso = date.year !== null ? `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}` : monthDayToIso(`${date.month}/${date.day}`, today);
    if (iso <= today) held.add(iso);
  }
  return [...held].sort();
}
