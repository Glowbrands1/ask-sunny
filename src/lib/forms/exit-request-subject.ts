import { editDistance } from "./typo-match";

/*
 * ============================================================================
 * THE EXIT FORM'S PERSON IS THE ONE THE MANAGER ASKED FOR (EXIT_REQUEST_NAME_IS_SUBJECT_ENABLED)
 * ============================================================================
 *
 * A district manager's report (owner Pau, 7 Dec 2026): "The employee must stay the person named in 'create exit for X',
 * never a manager or salon manager mentioned in the story." In "create exit for <A>. She told her salon manager <B> she
 * quits …" both names are the manager's words, so the roster check alone lets <B> through when the model passes <B>.
 *
 * Two readings, pure, of the manager's own words:
 *   `exitRequestName`   the person this message asks the exit form for: "create / make / start / do / need / draft an
 *                       exit (form) for <A>", "exit form for <A>", "termination / term / separation for <A>". The name
 *                       is the words typed in capitals right after "for" (or a roster name typed in any case), never a
 *                       pronoun, a title, or an exit word ("for immediate voluntary termination" names nobody).
 *   `onlyAfterATitle`   every mention of a person sits right after a title ("salon manager <B>", "SM <B>", "DM <B>"):
 *                       someone in the story, not the person leaving.
 */

const TITLE_WORDS = String.raw`(?:director|manager|supervisor|lead|coordinator|owner|dm|sd|asd|gm|agm|sm|asm|am|rm|hr|trainer|assistant)`;

/** Words that are never a person's name after "exit form for". */
const NOT_A_NAME = new Set([
  "her", "him", "them", "his", "their", "she", "he", "they", "the", "a", "an", "my", "our", "this", "that", "me", "us",
  "someone", "somebody", "employee", "an employee", "team", "member", "today", "tomorrow", "yesterday", "now",
  "immediate", "immediately", "involuntary", "voluntary", "term", "termination", "terminated", "resignation", "resigned",
  "separation", "exit", "form", "paperwork", "job", "abandonment", "no", "call", "show", "salon", "store", "manager",
  "director", "assistant", "please", "pls", "asap", "and", "who", "because", "since", "after", "she's", "he's",
]);

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordsOf = (name: string) => name.toLowerCase().replace(/[^\p{L}'\s-]/gu, " ").split(/\s+/).filter(Boolean);

const REQUEST = /\b(?:exit|termination|term|separation)(?:\s+(?:form|paperwork|packet))?\s+for\s+(?=((?:[\p{L}][\p{L}'’-]*\s*){1,4}))/giu;

/**
 * The person this message asks the exit form for, as typed, or null. `rosterNames` (display names) lets a name typed in
 * lower case count ("exit form for remy calder"); otherwise only words typed with a capital do.
 */
export function exitRequestName(message: string, rosterNames: readonly string[] = []): string | null {
  const text = message ?? "";
  for (const match of text.matchAll(REQUEST)) {
    const typed = match[1]!.trim().split(/\s+/);
    // Leading titles go: "exit form for salon manager <B>" asks for <B>.
    while (typed.length > 0 && new RegExp(`^(?:salon|store|${TITLE_WORDS.slice(3, -1)})$`, "i").test(typed[0]!)) typed.shift();
    const kept: string[] = [];
    for (const word of typed) {
      const clean = word.replace(/['’]s$/i, "");
      if (NOT_A_NAME.has(clean.toLowerCase())) break;
      kept.push(clean);
      if (kept.length === 3) break;
    }
    if (kept.length === 0) continue;
    const capitalised = kept.every((word) => /^\p{Lu}/u.test(word));
    if (capitalised) return kept.join(" ");
    // Lower case: only a roster person's name ("remy calder"), its first and last words in order.
    const phrase = kept.join(" ").toLowerCase();
    const roster = rosterNames.find((name) => {
      const full = wordsOf(name).join(" ");
      return full !== "" && (phrase === full || phrase.startsWith(`${full} `));
    });
    if (roster) return kept.slice(0, wordsOf(roster).length).join(" ");
  }
  return null;
}

/** Whether `asked` (the request's name) is `name`: the same words, a first name beside the full name, or a close spelling. */
export function sameRequestedPerson(asked: string, name: string): boolean {
  const a = wordsOf(asked);
  const b = wordsOf(name);
  if (a.length === 0 || b.length === 0) return false;
  const close = (x: string, y: string) => x === y || (x.length >= 4 && y.length >= 4 && editDistance(x, y) <= 1) || (x.length === 1 && y.startsWith(x)) || (y.length === 1 && x.startsWith(y));
  /* A word typed before the name ("exit form for TC <A>", a title abbreviation) is not part of it. */
  while (a.length > b.length && !close(a[0]!, b[0]!)) a.shift();
  if (a.length === 1 || b.length === 1) return close(a[0]!, b[0]!);
  return close(a[0]!, b[0]!) && close(a[a.length - 1]!, b[b.length - 1]!);
}

/** Every mention of any of `names` in `said` sits right after a title; false when none is mentioned. */
export function onlyAfterATitle(names: readonly string[], said: string): boolean {
  const afterTitle = new RegExp(String.raw`\b${TITLE_WORDS}\s*,?\s*$`, "i");
  let mentions = 0;
  for (const name of names.map((candidate) => candidate.trim()).filter(Boolean)) {
    const word = new RegExp(String.raw`(?<![\p{L}])${escape(name)}(?![\p{L}])`, "giu");
    for (const mention of said.matchAll(word)) {
      mentions += 1;
      if (!afterTitle.test(said.slice(Math.max(0, (mention.index ?? 0) - 40), mention.index))) return false;
    }
  }
  return mentions > 0;
}
