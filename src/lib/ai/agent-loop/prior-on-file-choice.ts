/**
 * ============================================================================
 * PRIOR ACTIONS: THE MANAGER'S STEPS, AND THE FORMS ON FILE AS A QUESTION
 * ============================================================================
 *
 * PRIOR_STATED_ONLY_ENABLED (Pau, 7 Dec 2026; decided; overrides the 26 Nov rule PRIOR_ON_FILE_ON_CARD_ENABLED whenever
 * the manager typed prior actions): "when a manager types prior actions ("previous coaching: ..."), ONLY those go on the
 * card. Never add forms-on-file on top of them. Instead, ask one short question like 'There's also a written CA from
 * Oct 12 on file — add it?'". `onFileAskShort` is that question.
 *
 * ON_FILE_REMOVE_CLEARS_ENABLED (Pau, 7 Dec 2026): "Remove everything listed as on file" must clear the forms on file
 * from Prior actions (with PRIOR_ON_FILE_ON_CARD_ENABLED on they were put back on the next card), and the reply must say
 * what is now on the card (`priorActionsNowLine`). `asksToRemoveOnFile` reads the manager's message for it.
 */

/** One form on file, as `finalizedPriorsOnFile` reads it (only the parts the question names). */
export interface OnFileForAsk {
  readonly form: string;
  readonly level?: string | null;
  readonly withHr?: string | null;
  readonly date: string | null;
}

const REMOVE_VERB = /\b(?:remove|removed|delete|take\s+(?:off|out|away)|take\s+(?:[\w']+\s+){1,6}?(?:off|out)|drop|clear|get\s+rid\s+of|erase|strip|leave\s+off|don'?t\s+(?:include|list|add))\b/i;
const ON_FILE = /\b(?:on\s*file|from\s+(?:the\s+)?file|forms?\s+(?:on|in)\s+(?:the\s+)?(?:file|system|record)|(?:the\s+)?(?:prior|previous|past)\s+forms?\s+(?:you|the\s+app|it)\s+added)\b/i;

/**
 * The manager asks to take the forms on file off the card: a remove verb and "on file" in one sentence ("Remove
 * everything listed as on file", "take the on file ones off", "delete the forms on file from prior actions"). A form
 * named "on file" only as history ("she has a CA on file") is not a removal: the verb is required, before or after.
 */
export function asksToRemoveOnFile(message: string): boolean {
  return message
    .split(/(?<=[.!?])\s+|\n+/)
    .some((sentence) => REMOVE_VERB.test(sentence) && ON_FILE.test(sentence));
}

const usDay = (iso: string | null) => {
  const found = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return found ? `${found[2]}/${found[3]}/${found[1]}` : null;
};

/** "a Written CA from 10/12/2026"; a draft with HR says so: "a Written CA (draft, with HR) from 10/12/2026". */
function named(prior: OnFileForAsk): string {
  const label = /corrective action/i.test(prior.form) ? `${prior.level ? `${prior.level.split(",")[0]!.trim().split(/\s+/)[0]} ` : ""}CA` : prior.form;
  const day = usDay(prior.date);
  return `${/^[AEIOU]/i.test(label) ? "an" : "a"} ${label}${prior.withHr ? ` (${prior.withHr})` : ""}${day ? ` from ${day}` : ""}`;
}

/** The one short question: "There's also a Written CA from 10/12/2026 on file — add it?" (several: "… and a Coaching Form from 09/12/2026 on file — add them?"). */
export function onFileAskShort(priors: readonly OnFileForAsk[]): string {
  const list = priors.map(named);
  const joined = list.length <= 2 ? list.join(" and ") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
  return `There's also ${joined} on file — add ${priors.length === 1 ? "it" : "them"}?`;
}

/** What the reply says after a removal: what Prior actions holds now, or that it is blank. */
export function priorActionsNowLine(priorActions: string | null): string {
  return priorActions && priorActions.trim()
    ? `I took the forms on file off Prior actions. Prior actions now: ${priorActions.trim()}.`
    : "I took the forms on file off Prior actions. Prior actions is now blank.";
}
