import { foldName } from "./fold-name";
import { rosterCompoundSurnameEnabled, sharedLoginNotStaffEnabled } from "@/lib/config/chat-quality-flags";

/**
 * ============================================================================
 * IS THE NAME THE MANAGER TYPED SOMEBODY ON THEIR TEAM?
 * ============================================================================
 *
 * A form's employee has always been free text in the manager's own spelling.
 * Production feedback: "Katlin" was accepted for a Kaitlyn without a word, and
 * the record carries the misspelling for good. Where the employee directory
 * knows who works at the manager's salons, the typed name is checked against
 * THAT LIST ONLY — the roster the caller passes in is already restricted to the
 * actor's own scope, and nothing here can widen it.
 *
 * WHAT IT NEVER DOES:
 *
 *   AUTOCORRECT. A close spelling is a question — "Did you mean Kaitlyn
 *   Smith?" — and the form is not offered until the manager answers it. An
 *   HR record naming the wrong person is worse than one with a typo.
 *
 *   CHOOSE BETWEEN PEOPLE. Two plausible matches are both put to the manager.
 *
 *   NAME SOMEBODY OUTSIDE THE ROSTER IT WAS GIVEN. Every suggestion is a row of
 *   that roster, and "no match" says nothing about who exists elsewhere.
 *
 *   BLOCK A NAME THE DIRECTORY DOES NOT HAVE. A new hire may not have synced
 *   yet; "no match" keeps the typed name and the manager is told so.
 *
 * PURE: no I/O. `employee-roster.ts` loads the scoped roster on the server.
 */

/** One employee the actor may file a form about. */
export interface RosterEmployee {
  /** Directory id — never shown, used only to tell two same-named people apart. */
  readonly id: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly preferredFirstName?: string | null;
  /** Ask Sunny salon ids (`loc-NNNN`) the employee is actively assigned to. */
  readonly salonIds: readonly string[];
  /**
   * NON_SALON_EMPLOYEE_NO_LOCATION_ENABLED: Woven places this person at no salon (their primary location was reviewed as
   * a non-salon location, such as Corporate). Set only with the flag on (`employee-roster.ts`); absent, as before.
   */
  readonly nonLocation?: true;
}

export type NameMatch =
  /** The typed name is this employee, spelled as the directory spells them. */
  | { kind: "exact"; employee: RosterEmployee; name: string }
  /** Close but not the same, or a lone first name: the manager confirms. */
  | { kind: "confirm"; candidates: { employee: RosterEmployee; name: string }[] }
  /** Nobody on the roster is close. The typed name stands, as typed. */
  | { kind: "none" }
  /** No roster to check against — the directory is empty or unavailable. */
  | { kind: "unchecked" };

/*
 * ============================================================================
 * DIRECTORY ROWS THAT ARE NOT A PERSON
 * ============================================================================
 *
 * The live Woven directory holds shared and service accounts alongside the
 * team — "Risk Management", "No Manager", "GlowBrands IT Support" — and the
 * matcher offered them like anybody else ("Did you mean No Manager?"). Their
 * position is no guide: "No Manager" is listed as a Tanning Consultant.
 *
 * CONSERVATIVE BY CONSTRUCTION. A row is left out only when EVERY word of its
 * name is a word for a department, a role or a system — so "Risk Management"
 * goes and "Kim Ferrante" cannot, and neither can a real person with one such
 * word in their name ("Hope Office" keeps "Hope"). Nothing is written to the
 * directory; the row is simply never a name suggestion on a form.
 */
const SERVICE_NAME_WORDS = new Set([
  "no", "none", "risk", "management", "manager", "managers", "it", "support", "help", "helpdesk",
  "desk", "admin", "administrator", "account", "accounts", "payroll", "hr", "office", "corporate",
  "franchise", "glowbrands", "glow", "brands", "operations", "ops", "system", "systems", "service",
  "services", "department", "team", "shared", "general", "front", "store", "salon", "test",
  "training", "loss", "prevention",
]);

/** Whether a directory row's name is a department, role or system rather than a person. */
export function isServiceAccountName(firstName: string, lastName: string): boolean {
  const words = `${firstName} ${lastName}`.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (words.length > 0 && words.every((word) => SERVICE_NAME_WORDS.has(word))) return true;
  return sharedLoginNotStaffEnabled() && isSharedLogin(lastName);
}

/*
 * SHARED_LOGIN_NOT_STAFF_ENABLED (ported from Ask Bubbles: a Location Manager,
 * 2 Nov 2026): a location's shared login, kept on the directory as
 * "<Location> Account" with a staff title, was listed as a team member — the
 * rule above keeps it because the place's name is not a department word. A
 * row whose LAST name is only a word for a login — Account, Accounts, Login,
 * Logins, Shared, Generic, Store, Salon (QA, 3 Nov) — is a login, whatever
 * its first name. Nothing is written to the directory.
 */
const LOGIN_SURNAMES = new Set(["account", "accounts", "login", "logins", "shared", "generic", "store", "salon"]);

function isSharedLogin(lastName: string): boolean {
  return LOGIN_SURNAMES.has(lastName.trim().toLowerCase());
}

/**
 * Typed names the manager already said to keep. The server request store
 * (`kept-typed-names.ts`) installs the reader. Unset — including every
 * client import of this file — `matchEmployeeName` is unchanged. A kept
 * name that would have been a confirm question is left as typed, so the
 * same two people are not asked about on every later turn.
 */
type KeptNameStore = ReadonlySet<string> | undefined;
let readKeptTypedNames: () => KeptNameStore = () => undefined;

export function installKeptTypedNames(read: () => KeptNameStore): void {
  readKeptTypedNames = read;
}

/** Same key the matcher uses, so the server store and the check agree. */
export function normalizeTypedName(text: string): string {
  return normalize(text);
}

/** How many close candidates are ever put to the manager. */
const MAX_SUGGESTIONS = 3;

export function displayName(employee: RosterEmployee): string {
  return `${employee.firstName.trim()} ${employee.lastName.trim()}`.replace(/\s+/g, " ").trim();
}

function normalize(text: string): string {
  return foldName(text)
    .toLowerCase()
    .replace(/['’.]/g, "")
    .replace(/[^a-z\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Optimal-string-alignment distance: insertions, deletions, substitutions, adjacent swaps. */
/**
 * ============================================================================
 * THE PERSON THE MANAGER NAMED IN FULL, READ AGAINST THE ROSTER
 * ============================================================================
 *
 * QA, 22 Oct 2026. The name reader takes a lower-case name only where the
 * sentence says one is being given ("CA for tess varga"), so "write up tess
 * varga, written warning", "can you write up tess varga?" and "Tess Varga
 * needs a written CA for missing the meeting" (read as two people, "missing"
 * and Tess Varga) came back with nobody. Where the words alone settle no one,
 * the roster this manager may file about can: a FULL name of somebody on it —
 * first (or preferred first) and last name, as whole words, any case — is that
 * person. Exactly one name, or nothing: two people named is a question, never a
 * guess, and a first name alone is never enough. Returns the roster's spelling.
 */
export function rosterNameNamedIn(text: string, roster: readonly RosterEmployee[]): string | null {
  // "remy calder's drawer came up short" names Remy Calder (QA, 22 Oct 2026, round 3).
  const said = ` ${normalize(text.replace(/(\p{L})['’]s(?![\p{L}])/gu, "$1"))} `;
  const names = new Set<string>();
  for (const employee of roster) {
    const last = normalize(employee.lastName);
    if (last === "" || isServiceAccountName(employee.firstName, employee.lastName)) continue;
    const firsts = [employee.firstName, employee.preferredFirstName ?? ""].map(normalize).filter(Boolean);
    for (const first of firsts) {
      const full = ` ${first} ${last} `;
      let at = said.indexOf(full);
      while (at !== -1) {
        // Somebody else in the account: "her coworker remy calder", "remy calder told me".
        const before = said.slice(Math.max(0, at - 40), at);
        const after = said.slice(at + full.length, at + full.length + 30);
        if (!OTHER_PARTY_BEFORE.test(before) && !OTHER_PARTY_AFTER.test(after)) {
          names.add(displayName(employee));
          break;
        }
        at = said.indexOf(full, at + 1);
      }
    }
  }
  return names.size === 1 ? [...names][0]! : null;
}

/** A name in these positions is a witness, visitor or coworker in the account, not the form's employee. */
const OTHER_PARTY_BEFORE =
  /\b(?:friends?|co-?workers?|coworkers?|colleagues?|customers?|clients?|guests?|visitors?|managers?|supervisors?|boyfriend|girlfriend|husband|wife|mom|mother|dad|father|sister|brother|according to|from|by)\s*$/;
const OTHER_PARTY_AFTER = /^(?:said|says|told|tells|reported|reports|saw|sees|noticed|notices|mentioned|heard)\b/;

export function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, (_, i) =>
    Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
      }
    }
  }
  return d[a.length]![b.length]!;
}

/**
 * Whether two name WORDS are plausibly the same word mistyped.
 *
 * Tighter for short words: "Ann" and "Dan" are one edit apart and are not a
 * typo of each other. Four letters or fewer allow one edit; longer, two. The
 * first letter must agree for a short word, which is where a different name
 * most often differs.
 */
function closeWord(typed: string, actual: string): boolean {
  if (typed === actual) return true;
  const shorter = Math.min(typed.length, actual.length);
  if (shorter <= 2) return false;
  const limit = shorter <= 4 ? 1 : 2;
  if (shorter <= 4 && typed[0] !== actual[0]) return false;
  return editDistance(typed, actual) <= limit;
}

/**
 * ROSTER_COMPOUND_SURNAME_ENABLED (the re-flip's rollback, 5 Nov 2026): a two-word (or longer) roster surname
 * against the typed surname words, word by word. Every typed word must be the roster word in its place, or a
 * typo of it — the full surname in order, or one of its words alone. A word of three letters or fewer counts
 * only exactly ("Ask" is not "Ash"). The summed edits, or null when the typed words are not this surname.
 */
export function compoundSurnameScore(typed: readonly string[], lastName: string): number | null {
  const parts = normalize(lastName).split(/[\s-]+/).filter(Boolean);
  const words = typed.map(normalize).filter(Boolean);
  if (parts.length < 2 || words.length === 0 || words.length > parts.length) return null;
  const pair = (word: string, part: string): number | null => {
    if (word === part) return 0;
    if (word.length <= 3 || part.length <= 3) return null;
    return closeWord(word, part) ? editDistance(word, part) : null;
  };
  if (words.length === parts.length) {
    let sum = 0;
    for (const [index, word] of words.entries()) {
      const score = pair(word, parts[index]!);
      if (score === null) return null;
      sum += score;
    }
    return sum;
  }
  if (words.length !== 1) return null;
  const scores = parts.map((part) => pair(words[0]!, part)).filter((score): score is number => score !== null);
  // One word of the surname alone is never the whole name: at least one edit, so it is asked, not filled.
  return scores.length > 0 ? Math.max(1, Math.min(...scores)) : null;
}

function firstNames(employee: RosterEmployee): string[] {
  return [employee.firstName, employee.preferredFirstName ?? ""]
    .map(normalize)
    .filter((name) => name.length > 0);
}

/**
 * Checks a typed employee name against the actor's scoped roster.
 *
 *   "Kaitlyn Smith" for Kaitlyn Smith        exact — the directory's spelling
 *   "kaitlyn smith"                          exact
 *   "Katlin Smith" / "Kaitlyn Smoth"         confirm: "Did you mean Kaitlyn Smith?"
 *   "Kaitlyn" with one Kaitlyn                confirm: a first name alone is a
 *                                            question, because the full name is
 *                                            what goes on the record
 *   "Kaitlyn" with two                       confirm, both offered
 *   "Zelda Quinn"                            none — kept as typed
 */
/** A trailing possessive on the typed name's last word ("Brindle's", "Brindle’s"): grammar, never part of a name. */
const POSSESSIVE = /['’]s$/i;

/**
 * The typed name without a trailing possessive, ONLY when that is the name the roster matches (the 266-chat run's
 * 053/116/117/138/237/239, QA 22 Nov 2026: "Odalys Brindle's" missed the roster and was carded with the "'s"). The
 * name as typed is kept when it matches exactly itself, when it has no possessive ("Ross" is a surname), or when the
 * name without it matches nobody.
 */
export function possessiveRead(typed: string, roster: readonly RosterEmployee[]): string {
  const trimmed = typed.trim();
  if (!POSSESSIVE.test(trimmed) || roster.length === 0) return typed;
  const bare = trimmed.replace(POSSESSIVE, "").trim();
  if (!bare || matchName(trimmed, roster).kind === "exact") return typed;
  return matchName(bare, roster).kind === "none" ? typed : bare;
}

export function matchEmployeeName(typed: string, roster: readonly RosterEmployee[]): NameMatch {
  return matchName(possessiveRead(typed, roster), roster);
}

function matchName(typed: string, roster: readonly RosterEmployee[]): NameMatch {
  if (roster.length === 0) return { kind: "unchecked" };
  const words = normalize(typed).split(" ").filter(Boolean);
  if (words.length === 0) return { kind: "none" };

  const typedFirst = words[0]!;
  const typedLast = words.length > 1 ? words[words.length - 1]! : null;

  const exact: RosterEmployee[] = [];
  const close: { employee: RosterEmployee; score: number }[] = [];

  for (const employee of roster) {
    const firsts = firstNames(employee);
    const last = normalize(employee.lastName);
    if (firsts.length === 0) continue;

    /*
     * ROSTER_COMPOUND_SURNAME_ENABLED, compound names first or last (QA's roster shapes, 6 Nov 2026): a two-word
     * first name ("Rosa Lind") is the first TWO typed words, and the rest is the surname — exact when it is the
     * surname, asked when it is an initial of it or close to it. "Rosa Lind T" emptied the card: "rosa" alone was
     * compared with "rosa lind".
     */
    const multiFirst = rosterCompoundSurnameEnabled()
      ? firsts.find((first) => first.includes(" ") && words.slice(0, first.split(" ").length).join(" ") === first)
      : undefined;
    if (multiFirst) {
      const rest = words.slice(multiFirst.split(" ").length);
      const restText = rest.join(" ");
      if (rest.length === 0) close.push({ employee, score: 0 });
      else if (restText === last) exact.push(employee);
      else if (rest.length === 1 && rest[0]!.length === 1) {
        if (last.split(/[\s-]+/).some((word) => word.startsWith(rest[0]!))) close.push({ employee, score: 1 });
      } else if (closeWord(restText, last)) close.push({ employee, score: editDistance(restText, last) });
      else {
        const compound = compoundSurnameScore(rest, employee.lastName);
        if (compound !== null) close.push({ employee, score: Math.max(1, compound) });
      }
      continue;
    }


    if (typedLast === null) {
      if (firsts.includes(typedFirst)) close.push({ employee, score: 0 });
      else if (firsts.some((first) => closeWord(typedFirst, first))) {
        close.push({ employee, score: Math.min(...firsts.map((first) => editDistance(typedFirst, first))) });
      }
      continue;
    }

    /*
     * A FULL NAME. A surname typed as an initial ("Kaitlyn S") is the same
     * person when the initial agrees — the conversation reader treats it so.
     */
    const lastMatches = typedLast.length === 1 ? last.startsWith(typedLast) : last === typedLast;
    if (firsts.includes(typedFirst) && lastMatches) {
      exact.push(employee);
      continue;
    }
    // ROSTER_COMPOUND_SURNAME_ENABLED: an initial may start any word of a two-word surname ("Severin F" for Ashdown
    // Ferrant) — asked, never filled (QA's roster shapes, 6 Nov 2026: it emptied the card).
    if (
      rosterCompoundSurnameEnabled() &&
      typedLast.length === 1 &&
      !lastMatches &&
      firsts.includes(typedFirst) &&
      last.split(/[\s-]+/).filter(Boolean).length > 1 &&
      last.split(/[\s-]+/).some((word) => word.startsWith(typedLast))
    ) {
      // With the initial-of-the-whole-surname matches, never instead of them: "Crystal R" offers both people whose
      // surname has a word starting with R (the real-roster check, 6 Nov 2026). An initial is never filled.
      exact.push(employee);
      continue;
    }
    const firstClose = firsts.some((first) => closeWord(typedFirst, first));
    const lastClose = typedLast.length > 1 && closeWord(typedLast, last);
    // ROSTER_COMPOUND_SURNAME_ENABLED: a two-word surname compared word by word.
    const compound = !lastMatches && !lastClose && rosterCompoundSurnameEnabled() ? compoundSurnameScore(words.slice(1), employee.lastName) : null;
    if (compound === 0 && firsts.includes(typedFirst) && words.length - 1 === normalize(employee.lastName).split(/[\s-]+/).filter(Boolean).length) {
      exact.push(employee);
      continue;
    }
    if (firstClose && (lastMatches || lastClose || compound !== null)) {
      const score =
        Math.min(...firsts.map((first) => editDistance(typedFirst, first))) +
        (compound !== null ? compound : typedLast.length > 1 ? editDistance(typedLast, last) : 0);
      close.push({ employee, score });
    }
  }

  if (exact.length === 1 && typedLast !== null && typedLast.length > 1) {
    return { kind: "exact", employee: exact[0]!, name: displayName(exact[0]!) };
  }
  // A surname initial, or two people with the same full name: the manager says which.
  const candidates = exact.length > 0 ? exact.map((employee) => ({ employee, score: 0 })) : close;
  /*
   * The 266-chat run's 117 (QA, 22 Nov 2026): "Brindle Tavish" for Tavish Brindle, the name in reverse order. When the
   * typed order matches nobody, the roster's own "<last> <first>" order is read: one person whose surname then first
   * (or preferred) name is exactly what was typed is that person. Roster data only; a reading that fits two is no match.
   */
  if (candidates.length === 0 && words.length >= 2) {
    const typedWords = words.join(" ");
    const reversed = roster.filter((employee) => firstNames(employee).some((first) => `${normalize(employee.lastName)} ${first}` === typedWords));
    if (reversed.length === 1) return { kind: "exact", employee: reversed[0]!, name: displayName(reversed[0]!) };
  }
  if (candidates.length === 0) return { kind: "none" };

  const ranked = [...candidates]
    .sort((a, b) => a.score - b.score || displayName(a.employee).localeCompare(displayName(b.employee)))
    .slice(0, MAX_SUGGESTIONS);
  const result: NameMatch = {
    kind: "confirm",
    candidates: ranked.map(({ employee }) => ({ employee, name: displayName(employee) })),
  };
  const kept = readKeptTypedNames();
  if (kept?.has(normalize(typed))) return { kind: "unchecked" };
  return result;
}

/* ------------------------------------------------- asking, and answering --- */

/**
 * The question, in a fixed shape so the next turn can recognise the answer to
 * it. The bolded names are the only thing `readNameConfirmation` reads, and
 * every one of them is re-checked against the roster before it is used.
 */
export function nameConfirmationQuestion(typed: string, candidates: readonly string[]): string {
  if (candidates.length === 1) {
    return `Did you mean **${candidates[0]}**? I couldn't find **${typed}** exactly in the employee list for your salons, so I want to be sure before it goes on the form. Reply "yes" to use **${candidates[0]}**, or "no" to keep **${typed}** as you typed it.`;
  }
  const names = candidates.map((name) => `**${name}**`);
  return `Did you mean ${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}? More than one person on your team is a close match for **${typed}**, so tell me which one — or say "keep ${typed}" to use the name exactly as you typed it.`;
}

const ASKED = /^Did you mean ((?:\*\*[^*]+\*\*(?:, | or )?)+)\?/;

export const AFFIRMATIVE =
  /^\s*(?:yes|yeah|yep|yup|correct|right|that'?s (?:right|correct|her|him|them|the one)|exactly|y|sure|please do|use (?:that|it))\b[\s.!,]*(?:please|thanks?|thank you)?[\s.!]*$/i;
const NEGATIVE =
  /^\s*(?:no|nope|nah|n|keep (?:it|that|the name)?(?: as (?:i )?typed| as is)?|keep\s+.+|leave it|as typed|that'?s (?:wrong|not (?:her|him|them|it|right)))\b/i;

/** The manager's answer to a name question keeps the name as typed ("no", "keep it as typed"): today's reading, for a recorded question (agent loop). */
export function saysNo(answer: string): boolean {
  return NEGATIVE.test(answer);
}

export type NameConfirmation =
  /** The manager said yes to the single name Sunny suggested. */
  | { kind: "accepted"; name: string }
  /** The manager said keep what they typed. */
  | { kind: "declined" }
  | null;

/**
 * Reads the manager's reply to `nameConfirmationQuestion`, if the turn before
 * it asked one. Only the most recent question counts, and only a bare yes/no
 * answers it — "yes, Kaitlyn Smith" or a different name is an ordinary name
 * the proposal reads the usual way.
 *
 * The suggested name it returns is UNTRUSTED (the history comes from the
 * browser). The caller re-checks it against the scoped roster.
 */
export function readNameConfirmation(
  conversation: readonly { role: string; content: string }[],
): NameConfirmation {
  const turns = conversation.filter((turn) => typeof turn.content === "string");
  const last = turns[turns.length - 1];
  if (!last || last.role !== "user") return null;
  const asked = [...turns.slice(0, -1)].reverse().find((turn) => turn.role === "assistant");
  if (!asked) return null;
  const question = ASKED.exec(asked.content.trim());
  if (!question) return null;
  const names = [...question[1]!.matchAll(/\*\*([^*]+)\*\*/g)].map((match) => match[1]!.trim());

  if (AFFIRMATIVE.test(last.content)) {
    return names.length === 1 ? { kind: "accepted", name: names[0]! } : null;
  }
  if (NEGATIVE.test(last.content)) return { kind: "declined" };
  return null;
}

/**
 * Whether a turn is a bare answer to a pending name question — so an open
 * intake continues on "yes" instead of the turn going to retrieval.
 */
export function answersNameConfirmation(
  history: readonly { role: string; content: string }[],
  question: string,
): boolean {
  return readNameConfirmation([...history, { role: "user", content: question }]) !== null;
}

/**
 * Every "Did you mean" exchange the manager settled in this conversation, as
 * typed -> chosen. Used where the conversation is re-read later — the currency
 * check at creation — so a card for "Kaitlyn Smith" is recognised as the
 * answer to "Katlin" rather than refused as a different person.
 */
export function acceptedNameSuggestions(
  conversation: readonly { role: string; content: string }[],
): string[] {
  return settledNameQuestions(conversation).accepted;
}

const TYPED_IN_QUESTION = /(?:couldn't find|a close match for) \*\*([^*]+)\*\*/;

/**
 * Both halves of every settled question: the names accepted, and the typed
 * names the manager said to keep. A kept name is not asked about again.
 */
export function settledNameQuestions(
  conversation: readonly { role: string; content: string }[],
): { accepted: string[]; kept: string[] } {
  const accepted: string[] = [];
  const kept: string[] = [];
  for (let index = 1; index < conversation.length; index += 1) {
    if (conversation[index]!.role !== "user") continue;
    const upTo = conversation.slice(0, index + 1);
    const reading = readNameConfirmation(upTo);
    if (reading?.kind === "accepted") accepted.push(reading.name);
    if (reading?.kind === "declined") {
      const asked = [...upTo.slice(0, -1)].reverse().find((turn) => turn.role === "assistant");
      const typed = asked ? TYPED_IN_QUESTION.exec(asked.content)?.[1]?.trim() : undefined;
      if (typed) kept.push(typed);
    }
  }
  return { accepted, kept };
}

/**
 * Port from the sibling app (its QA's live re-test, 21 Nov 2026): a two-word name the roster reads as this roster person
 * ALONE, by a close spelling ("<First> <Lastx>" for <First> <Lasty>), is this person's misspelt name. Another roster
 * person's exact name, two close people, or no roster id: never. The card and the drafted write-up put the corrected name
 * in place of the old spelling (`short-name.ts` withCorrectedSpelling).
 */
export function rosterSpellingOf(id: string | null, roster: readonly RosterEmployee[]): ((name: string) => boolean) | undefined {
  if (!id || roster.length === 0) return undefined;
  if (!roster.some((row) => row.id === id)) return undefined;
  return (name: string) => {
    const match = matchEmployeeName(name, roster);
    return match.kind === "confirm" && match.candidates.length === 1 && match.candidates[0]!.employee.id === id;
  };
}
