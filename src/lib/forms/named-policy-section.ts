import {
  animalAnywhereEnabled,
  cleaningPolicyIsCareAndCleaningEnabled,
  closeSpellingMatchEnabled,
  headingDistinctiveWordsEnabled,
  wovenTrainingConductEnabled,
} from "@/lib/config/chat-quality-flags";

import { closeWordDistance } from "./close-spelling";

import { cleaningIncidentPhrase, groundConductPolicy, isWovenWorkReading, readCaPolicy, STANDARDS_OF_CONDUCT } from "./ca-policy";
import {
  OFFENSE_MANUAL_SECTIONS,
  findManualSection,
  manualSectionHeadings,
  offenseKeyForManualHeading,
  type ManualChunk,
  type ManualSection,
} from "./official-policy-manual";
import { specificTopicSection } from "./specific-policy-topics";

/**
 * ============================================================================
 * "VIOLATING VISITORS AT WORK POLICY" — A POLICY THE MANAGER NAMED, FOUND IN
 * THE MANUAL BY ITS OWN HEADING
 * ============================================================================
 *
 * District Manager feedback, 21 Oct 2026: "create verbal CA for <employee> for
 * violating visitors at work policy on 10-10-26 …" came back with no policy
 * named in the reply, no offense box, and no Direct policy line. The manual
 * has the section — "Visitors in the Workplace", printed page 30 — but only
 * the handful of policies `ca-policy.ts` knows by name (Standards of Conduct,
 * Attendance, Dress Code, …) were ever read out of a manager's words.
 *
 * So a policy the manager names is matched against THE PINNED MANUAL'S OWN
 * SHEET HEADINGS, as the manual prints them, not against a list kept here:
 *
 *   the manager's words and a heading are compared word by word, ignoring
 *   filler ("the", "in", "at", "policy"), a plural "s", and a word that is
 *   the start of the other ("work" / "workplace");
 *
 *   every word the manager used must be in the heading, and every word of the
 *   heading in what they said (a heading word like "usage" or "workplace" may
 *   be left off);
 *
 *   exactly one heading may match. None, or two, and nothing is cited: the
 *   manager completes the policy, as on any form whose offense the manual
 *   does not name. A citation of the wrong section of a real manual looks
 *   checked, and that is the failure this must never produce.
 *
 * Nothing here composes a citation. The headings are the ones
 * `manualSectionHeadings` reads off the sheets (never the contents page), and
 * the heading and its page come from the manual's rows through
 * `findManualSection`, exactly as for a ticked box. `policy-change.ts` reads a
 * heading named whole, after the form exists; this reads the manager's own
 * words for one, before it does. Pure.
 */

/** A phrase the manager used to name a policy, as they wrote it. */
export interface NamedPolicy {
  /** The words between the verb and "policy": "visitors at work". */
  readonly phrase: string;
  /** Where it was found, for "the latest named wins". */
  readonly index: number;
}

/**
 * "violating visitors at work policy", "violated the cell phone policy",
 * "breach of our visitor policy", "against the no visitors policy". The verb is
 * what makes the words a policy's name rather than a mention of one.
 */
const NAMED_POLICY =
  /\b(?:violat(?:ing|ed|es|e|ion\s+of)|broke|breaking|breach(?:ed|ing)?(?:\s+of)?|against|(?:did\s*n[o']?t|didn't|not|failed\s+to|refused\s+to)\s+follow(?:ing)?)\s+(?:the\s+|our\s+|a\s+|company'?s?\s+)?((?:[a-z][a-z'&/-]*\s+){1,5}?)polic(?:y|ies)\b/gi;

/** Words a heading match ignores on either side. */
const FILLER = new Set([
  "the", "a", "an", "in", "at", "on", "of", "for", "to", "and", "with", "from", "our", "company", "companys",
  "company's", "policy", "policies", "rule", "rules", "section",
]);

/**
 * Heading words a manager may leave off: "cell phone" for "Cell Phone Usage",
 * "visitor policy" for "Visitors in the Workplace". Never the words that tell
 * one section from another.
 */
const OPTIONAL_HEADING_WORDS = new Set([
  "usage", "use", "procedure", "procedures", "guidelines", "requirements", "expectations", "workplace",
]);

/*
 * HEADING_DISTINCTIVE_WORDS_ENABLED (port from Ask Bubbles 3bb6a3bdb; its QA, 13 Nov 2026, from the 17s live check:
 * "violating the retaliaton policy", and even "retaliation policy", named no section, because "Retaliation is Prohibited"
 * wanted "is prohibited" said too). A heading is named by its distinctive words; these generic heading words may be left
 * off as well ("procedures", "guidelines", "requirements" already may). Of this app's 166 JBA Policy Manual headings
 * (`src/test/fixtures/jba-manual-production-151.json`) this changes two: "Retaliation is Prohibited" (→ "retaliation")
 * and "Emergency Situation Notification Requirement" (→ "emergency situation notification"). "standards" is
 * deliberately not here: Standards of Conduct stays with `ca-policy.ts`'s own reading. A distinctive word two headings
 * share still names neither (`manualSectionNamedBy`). The tool loop reads the same readers (`agent-loop/tools.ts`:
 * policy_not_in_manual, confirm_policy, the G18 policy question). Off, as before.
 */
const GENERIC_HEADING_WORDS = new Set(["is", "are", "prohibited", "requirement"]);

/** A heading word the manager may leave off. */
function optionalHeadingWord(word: string): boolean {
  return OPTIONAL_HEADING_WORDS.has(word) || (headingDistinctiveWordsEnabled() && GENERIC_HEADING_WORDS.has(word));
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .split(/[^a-z0-9']+/)
    .map((word) => word.replace(/'s$/, "").replace(/'/g, ""))
    .filter((word) => word !== "" && !FILLER.has(word));
}

function stem(word: string): string {
  return word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
}

/** The same word, a plural of it, or one that starts the other ("work" / "workplace"). */
function sameWord(a: string, b: string): boolean {
  const x = stem(a);
  const y = stem(b);
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 4 && long.startsWith(short);
}

/**
 * Whether the manager's words name this heading.
 *
 * A HEADING THAT PRINTS ALTERNATIVES — "Cell Phone/Smart Watch Policy" — is
 * named by either of them: "the cell phone policy" leaves "smart watch" off,
 * and every word it does use is still the heading's. "Phone" alone still
 * names nothing.
 */
export function namesHeading(phrase: string, heading: string): boolean {
  const said = words(phrase);
  const printed = words(heading);
  if (said.length === 0 || printed.length === 0) return false;
  const covered = (part: readonly string[]) =>
    part.every((word) => optionalHeadingWord(word) || said.some((other) => sameWord(word, other)));
  return (
    said.every((word) => printed.some((other) => sameWord(word, other))) &&
    (covered(printed) || headingAlternatives(heading).some((part) => part.length > 0 && covered(part)))
  );
}

/** "Cell Phone/Smart Watch Policy" → [cell, phone], [smart, watch]; a heading with no slash has none. */
function headingAlternatives(heading: string): string[][] {
  const parts = heading.split("/");
  return parts.length < 2 ? [] : parts.map(words);
}

/** Every policy the manager named, in the order they named them. Questions name none. */
/*
 * "THE CELL PHONE POLICY." — a line that is only a policy's name: the answer to
 * "Which policy applies?" (ported from Ask Bubbles, QA follow-up 22 Oct 2026).
 */
const POLICY_LINE = /^\s*(?:the\s+|our\s+)?((?:[a-z][a-z'&/-]*\s+){1,5}?)polic(?:y|ies)\s*[.!]?\s*$/i;

/*
 * "SHE KNOWS THE POLICY." is a sentence about a policy, not its name — a
 * person or a verb in the words before "policy" (review, 22 Oct 2026: it was
 * read as a policy called "She knows the", and the described Cell Phone/Smart
 * Watch Policy was lost).
 */
const NOT_A_NAME =
  /\b(?:she|he|they|i|we|you|her|his|their|him|them|it|was|were|is|are|has|had|have|knows?|knew|signed|read|reviewed|reminded|told|understands?|acknowledged|got|received|explained|about|of|with|by|to)\b/i;

/*
 * ANIMAL_ANYWHERE_ENABLED (QA SX5 / the sibling app's LS-B11, 27 Oct 2026): the manager typed "cite
 * animals in the workplace policy", and the line was read as a policy called
 * "cite animals in the workplace", which no heading answers, so the form kept
 * Standards of Conduct. With the flag on the instruction word is not part of
 * the name. Off, as before.
 */
function citedName(phrase: string): string {
  if (!animalAnywhereEnabled()) return phrase;
  return phrase.replace(/^(?:please\s+)?(?:cite|use|quote|reference|apply|put)\s+(?:the\s+|our\s+)?/i, "").trim() || phrase;
}

export function namedPolicies(text: string): NamedPolicy[] {
  const found = namedPolicyPhrases(text);
  /*
   * WOVEN_TRAINING_CONDUCT_ENABLED: "for not signing the woven policies" names the policies kept IN Woven, not
   * a policy called "the woven" (live chat, 5 Nov 2026). Where the account reads as Woven work not done, a
   * phrase with Woven in it names no policy. Off, as before.
   */
  if (!wovenTrainingConductEnabled() || !found.some((named) => /\bwoven\b/i.test(named.phrase))) return found;
  if (!isWovenWorkReading(readCaPolicy(text))) return found;
  return found.filter((named) => !/\bwoven\b/i.test(named.phrase));
}

function namedPolicyPhrases(text: string): NamedPolicy[] {
  const found: NamedPolicy[] = [];
  for (const sentence of (text ?? "").matchAll(/[^.!?\n]+[.!?]*/g)) {
    if (/\?\s*$/.test(sentence[0])) continue;
    // A line that is only the name — not "violation of company policy", which names none.
    const line = /\b(?:violat|breach|broke|against|follow)/i.test(sentence[0]) ? null : POLICY_LINE.exec(sentence[0]);
    if (line && words(line[1]!).length > 0 && !NOT_A_NAME.test(line[1]!)) {
      found.push({ phrase: citedName(line[1]!.trim()), index: sentence.index });
    }
    for (const match of sentence[0].matchAll(NAMED_POLICY)) {
      const phrase = match[1]!.trim();
      if (words(phrase).length === 0) continue;
      found.push({ phrase, index: sentence.index + match.index });
    }
  }
  return found;
}

export interface NamedManualSection {
  /** What the manager called it. */
  readonly phrase: string;
  /** The section, as the manual names and paginates it. */
  readonly section: ManualSection;
  /** The offense box that section is cited under: its own box where it has one, otherwise Violation of Company Policies. */
  readonly offenseKey: string;
  /** Further sections the same incident is cited under (POLICY_SPECIFIC_TOPICS_ENABLED): Animals, then Visitors. */
  readonly also?: readonly ManualSection[];
}

/**
 * The manual section the manager named, or null.
 *
 * THE LATEST NAMED POLICY THAT THE MANUAL ANSWERS, and only one that answers
 * unambiguously. A phrase no heading matches cites nothing.
 */
/*
 * CLEANING_POLICY_IS_CARE_AND_CLEANING_ENABLED (QA's ruling, 14 Nov 2026). "The cleaning policy", "cleaning duties",
 * "cleaning procedures": "cleaning" is the heading's own word, so the phrase names the one heading that has it (Care and
 * Cleaning of Equipment and Facilities). "The sanitation policy" is not the heading's word: it is asked about
 * (`closePolicyQuestion`), never cited outright.
 */
const CLEANING_POLICY_PHRASE = /^(?:the\s+|our\s+|a\s+)?cleaning(?:\s+(?:duties|duty|procedures?|checklists?|standards?|rules?))?$/i;
const SANITATION_POLICY_PHRASE = /^(?:the\s+|our\s+|a\s+)?sanit(?:ation|izing|ize|izer)(?:\s+(?:duties|duty|procedures?|checklists?|standards?|rules?))?$/i;
const CLEANING_HEADING = /\bcleaning\b/i;

/** The one manual heading with "cleaning" in it, or null (none, or more than one). */
function cleaningHeading(headings: readonly string[]): string | null {
  const found = [...new Set(headings.filter((heading) => CLEANING_HEADING.test(heading)))];
  return found.length === 1 ? found[0]! : null;
}

export function namedManualSection(input: {
  readonly text: string;
  readonly chunks: readonly ManualChunk[] | null;
}): NamedManualSection | null {
  if (!input.chunks || input.chunks.length === 0) return null;
  const headings = manualSectionHeadings(input.chunks);
  for (const named of [...namedPolicies(input.text)].reverse()) {
    const matches = [...new Set(headings.filter((heading) => namesHeading(named.phrase, heading)))];
    // CLOSE_SPELLING_MATCH_ENABLED: no heading as spelled, one heading confidently by close spelling ("Care and Clening").
    if (matches.length === 0 && closeSpellingMatchEnabled()) {
      const close = closeHeadingReading(named.phrase, headings);
      if (close.confident) matches.push(close.confident);
    }
    // CLEANING_POLICY_IS_CARE_AND_CLEANING_ENABLED: "the cleaning policy" names the heading with "cleaning" in it.
    if (matches.length === 0 && cleaningPolicyIsCareAndCleaningEnabled() && CLEANING_POLICY_PHRASE.test(named.phrase.trim())) {
      const heading = cleaningHeading(headings);
      if (heading) matches.push(heading);
    }
    if (matches.length !== 1) continue;
    const section = findManualSection(input.chunks, matches);
    if (!section) continue;
    return { phrase: named.phrase, section, offenseKey: offenseKeyForManualHeading(section.heading) };
  }
  return null;
}

/**
 * The one section of the manual these words name as a heading (every word said in the heading, every heading word
 * said), or null when no heading, or more than one, answers. Port from Ask Bubbles (fee69631; its QA's round 2, 22 Nov
 * 2026): a loop card's heading is already a heading of the pinned manual, so it is looked up as one, never through
 * `namedPolicies`, whose NOT_A_NAME rule reads "of", "to", "with", "by" or "about" as a sentence about a policy
 * ("Care and Cleaning of Equipment and Facilities" named nothing).
 */
export function manualSectionNamedBy(phrase: string, chunks: readonly ManualChunk[] | null): ManualSection | null {
  if (!chunks || chunks.length === 0 || words(phrase).length === 0) return null;
  const headings = manualSectionHeadings(chunks);
  const matches = [...new Set(headings.filter((heading) => namesHeading(phrase, heading)))];
  if (matches.length === 1) return findManualSection(chunks, matches);
  // CLOSE_SPELLING_MATCH_ENABLED: no heading as spelled, one heading confidently by close spelling.
  if (matches.length === 0 && closeSpellingMatchEnabled()) {
    const close = closeHeadingReading(phrase, headings);
    if (close.confident) return findManualSection(chunks, [close.confident]);
  }
  return null;
}

/**
 * ============================================================================
 * CLOSE_SPELLING_MATCH — "CARE AND CLENING POLICY" IS THE MANUAL'S "CARE AND
 * CLEANING"
 * ============================================================================
 *
 * Pau, via QA, 13 Nov 2026: a policy the manager names one letter off cited
 * nothing, because a heading matched only as spelled. With the flag on, a
 * phrase no heading answers as spelled is read again, allowing close
 * spellings (`close-spelling.ts`), by the same rule otherwise: every word said
 * in the heading, every heading word said.
 *
 *   A heading's title before " of " answers for the heading ("Care and
 *   Cleaning" for "Care and Cleaning of Equipment and Facilities"), and each
 *   side of a slash, as for an exact match.
 *
 *   CONFIDENT: exactly one heading answers, and at most one of the words is
 *   off, by one letter. It is cited under the manual's own heading and page, so the
 *   form carries the manual's spelling. The manual's titles are never changed;
 *   only the manager's words are mapped to one.
 *
 *   NOT CONFIDENT: two or more headings answer, or one answers only with two
 *   letters off or more than one word off. Nothing is cited; the manager is
 *   asked "Did you mean …?" (`closePolicyQuestion`).
 *
 * A phrase a heading answers as spelled never comes here. Off, never read.
 */
export interface CloseHeadingReading {
  /** The one heading the phrase names by close spelling, when the match is confident. */
  readonly confident: string | null;
  /** Every heading the phrase may name by close spelling, in the manual's order, when none is confident. */
  readonly candidates: readonly string[];
}

export function closeHeadingReading(phrase: string, headings: readonly string[]): CloseHeadingReading {
  const scored = new Map<string, { off: number; far: boolean }>();
  for (const heading of headings) {
    if (scored.has(heading)) continue;
    // Each side of a slash, and the title before " of " ("Care and Cleaning" of Equipment and Facilities).
    const sides = [heading, ...(heading.includes("/") ? heading.split("/") : [])].flatMap((side) => {
      const lead = /^(.+?)\s+of\s+\S/i.exec(side)?.[1];
      return lead && words(lead).length >= 2 ? [side, lead] : [side];
    });
    const best = sides
      .map((side) => closeHeadingScore(phrase, side))
      .filter((score): score is { off: number; far: boolean } => score !== null)
      .sort((a, b) => a.off - b.off || Number(a.far) - Number(b.far))[0];
    if (best) scored.set(heading, best);
  }
  const all = [...scored.entries()];
  if (all.length === 1 && all[0]![1].off <= 1 && !all[0]![1].far) return { confident: all[0]![0], candidates: [] };
  return { confident: null, candidates: all.map(([heading]) => heading) };
}

/** How many words are off, and whether any is two letters off; null when the phrase does not name the heading. */
function closeHeadingScore(phrase: string, heading: string): { off: number; far: boolean } | null {
  const said = words(phrase);
  const printed = words(heading);
  if (said.length === 0 || printed.length === 0) return null;
  let off = 0;
  let far = false;
  const distance = (a: string, b: string): number | null => {
    if (sameWord(a, b)) return 0;
    return closeWordDistance(stem(a), stem(b));
  };
  for (const word of said) {
    const found = printed.map((other) => distance(word, other)).filter((value): value is number => value !== null);
    if (found.length === 0) return null;
    const nearest = Math.min(...found);
    if (nearest > 0) {
      off += 1;
      far ||= nearest > 1;
    }
  }
  const covered = printed.every(
    (word) => optionalHeadingWord(word) || said.some((other) => distance(other, word) !== null),
  );
  return covered ? { off, far } : null;
}

/**
 * "Did you mean **Care and Cleaning** (page 21)?" — the question for a policy
 * named close to one or more headings but not confidently, or null.
 */
export function closePolicyQuestion(phrase: string, chunks: readonly ManualChunk[] | null): string | null {
  if (!closeSpellingMatchEnabled() || !chunks || chunks.length === 0 || words(phrase).length === 0) return null;
  const headings = manualSectionHeadings(chunks);
  if (headings.some((heading) => namesHeading(phrase, heading))) return null;
  const read = closeHeadingReading(phrase, headings);
  // CLEANING_POLICY_IS_CARE_AND_CLEANING_ENABLED: "the sanitation policy" is asked about the heading with "cleaning" in it.
  const sanitation = cleaningPolicyIsCareAndCleaningEnabled() && SANITATION_POLICY_PHRASE.test(phrase.trim()) ? cleaningHeading(headings) : null;
  const close = sanitation && !read.confident && read.candidates.length === 0 ? { confident: null, candidates: [sanitation] } : read;
  if (close.confident || close.candidates.length === 0) return null;
  const listed = close.candidates.slice(0, 3).flatMap((heading) => {
    const section = findManualSection(chunks, [heading]);
    return section ? [`**${section.heading}** (page ${section.page})`] : [];
  });
  if (listed.length === 0) return null;
  const options = listed.length === 1 ? listed[0]! : `${listed.slice(0, -1).join(", ")} or ${listed.at(-1)}`;
  return `**Policy:** I don't see a section of the policy manual called "${phrase}". Did you mean ${options}? Tell me which, and I'll cite it; I won't pick one for you.`;
}


/**
 * ============================================================================
 * "REMY WAS TALKING ON HER CELL PHONE" — A POLICY THE MANAGER DESCRIBED
 * ============================================================================
 *
 * District Manager feedback, 21 Oct 2026: "create a verbal corrective action
 * form for <employee>. on 10-20-26 <employee> was talking on her cell phone
 * for over 30 minutes" was cited under the Standards of Conduct. The manual
 * has a section for it — "Cell Phone/Smart Watch Policy", printed page 19 —
 * but the manager described the conduct rather than naming a policy, so the
 * reading above never ran and the model's catch-all box stood.
 *
 * So the manager's ACCOUNT is read against the same pinned sheet headings, at
 * runtime, by the words that tell one heading from another:
 *
 *   A HEADING'S DISTINCTIVE WORDS are its own, less filler and less the words
 *   every salon account uses (company, employee, work, time, client, salon,
 *   shift, form, action, payroll, …). A heading with one word of its own at
 *   all ("Shoes", "Attendance", "Overtime") never answers; each side of a
 *   heading's slash is its own candidate ("Cell Phone", "Smart Watch").
 *
 *   THE ACCOUNT MUST USE ALL OF THEM, IN ORDER — "cell phone", "smart watch"
 *   — with only filler between. A word that merely appears ("left the door
 *   open" is not the Open Door Policy) does not. One relaxation: the object
 *   the employee had — "on her phone" — names the thing a two-word heading is
 *   about ("Cell Phone") when that word is in no other heading of the manual.
 *
 *   INCIDENTAL MENTIONS ARE NOT ACCOUNTS: "her phone number", "called in by
 *   phone", a question, or a sentence that states a rule ("belts must not
 *   hold cell phones") names nothing.
 *
 *   EXACTLY ONE HEADING, counted over every heading of the manual. None, or
 *   two ("a belt that holds her cell phone", social media under two
 *   headings), and nothing is cited, as for a named policy.
 *
 *   AND ONLY A SECTION THE MANUAL TITLES A POLICY. Checked against all of the
 *   real manual's headings: an account's ordinary words say plenty of
 *   section names that are not policies ("payroll deduct applies" is
 *   Payroll Deductions on every form that answered the payroll question;
 *   "time records", "shift replacement", "visitors"). A section the manual
 *   calls a Policy ("Cell Phone/Smart Watch Policy", "Social Media Policy")
 *   is one a manager can be held to from their own description; any other is
 *   cited only when the manager names it.
 *
 * NEVER OVER WHAT ALREADY DECIDES THE POLICY. A policy the manager named —
 * one `ca-policy.ts` knows, or any "violating the … policy", found or not —
 * and an account that reads as attendance, a late opening, dress code, or a
 * conduct incident the Standards of Conduct lists, each leave this silent.
 * The drafting route also leaves a box with its own specific section
 * (Tardiness, Absenteeism, Dress Code) standing; the Standards of Conduct is
 * the manual's catch-all, and the section the account describes is the more
 * specific of the two.
 *
 * Pure. The headings, their pages and the box come from the manual's rows,
 * exactly as for a named policy.
 */

/** Words every account uses, which tell no heading from another. */
const GENERIC = new Set([
  "employee", "employer", "employment", "work", "worked", "working", "workplace", "time", "times", "day",
  "days", "hour", "hours", "minute", "minutes", "customer", "client", "guest", "salon", "store", "location",
  "shop", "shift", "manager", "management", "team", "staff", "general", "other", "new", "service",
  "product", "procedure", "use", "usage", "using", "used", "requirement", "information", "record", "form",
  "action", "request", "status", "statement", "notification", "report", "reporting", "overview", "safety",
  "outside", "termination", "account", "property", "pay", "payroll", "deduct", "deduction", "benefit",
  "corrective", "warning", "verbal", "written", "final", "coaching", "manual", "jba", "proper", "no",
  "non", "related", "recommendation", "guideline", "regulation", "it", "as", "per", "is", "be", "&",
]);

/** Words that may stand between a heading's words in an account: "talking on the cell phone". */
const BETWEEN = new Set([...FILLER, "her", "his", "their", "my", "your", "its", "own", "personal"]);

/** Whose thing it was: "on HER phone". */
const POSSESSIVE = new Set(["her", "his", "their", "my", "your"]);

/** What makes the word a label for something else: "phone number". */
const SOMETHING_ELSE = new Set(["number", "numbers", "no", "#", "list", "book"]);

/** A means of communication, not conduct: "called in by phone". */
const BY_MEANS = /\b(?:by|via|over\s+the|through\s+the)\s*$/;

/** A sentence stating a rule rather than what happened. */
const RULE = /\b(?:must|shall|may\s+not|(?:is|are)\s+not\s+(?:allowed|permitted)|not\s+permitted|prohibited|polic(?:y|ies)\s+(?:says?|states?))\b/i;

/** An account a box with its own section governs: attendance, a late opening, dress code. */
const OWN_BOX =
  /\b(?:late|lateness|tardy|tardiness|left early|leaving early|clocked out early|absent|absence|absences|absenteeism|no[- ]call|no[- ]show|called (?:out|off)|call[- ]?off|missed (?:her|his|their|a|the) shift|open(?:ed|ing)? (?:the |our |her |his )?(?:salon|store|location|shop|doors)|opener|dress(?:ed)?(?: code)?|uniform|apron|shirts?|pants|jeans|shorts|leggings|shoes|sneakers|sandals|flip[- ]flops|slippers|belts?|hair|beard|jewelry|piercings?|tattoos?|make[- ]?up|nails)\b/i;

/** The manual titles the section a policy: "Cell Phone/Smart Watch Policy", "Social Media Policy". */
const TITLED_POLICY = /\bpolic(?:y|ies)\b/i;

function plain(word: string): string {
  const w = word.replace(/'s$/, "").replace(/'/g, "");
  if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(?:ches|shes|xes|sses)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

/**
 * The same word, a plural of it, or — for a heading noun made from a verb —
 * the verb's -ing form: a friend VISITING is a visitor. Not "visit" or
 * "visited": a district manager's salon visit is not a visitor.
 */
function sameAccountWord(said: string, printed: string): boolean {
  const a = plain(said);
  const b = plain(printed);
  if (a === b) return true;
  const made = /^(.{4,}?)(?:or|ion)$/.exec(b);
  return made !== null && a === `${made[1]}ing`;
}

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .split(/[^a-z0-9'#&]+/)
    .filter((token) => token !== "");
}

interface Candidate {
  readonly heading: string;
  /** The words an account must use, in order. */
  readonly required: readonly string[];
  /** Words that may stand alone after a possessive — "her phone" — because they name this heading only. */
  readonly objects: readonly string[];
}

function candidatesOf(headings: readonly string[]): Candidate[] {
  const parts = headings.flatMap((heading) =>
    heading.split("/").map((part) => ({ heading, content: words(part).map(plain), alternative: heading.includes("/") })),
  );
  const out: Candidate[] = [];
  for (const { heading, content, alternative } of parts) {
    if (content.length < 2) continue;
    const required = content.filter((word) => !GENERIC.has(word) && !OPTIONAL_HEADING_WORDS.has(word));
    if (required.length === 0) continue;
    /*
     * ONE WORD OF ITS OWN IS ENOUGH only beside words the manager may leave
     * off anyway ("Visitors in the Workplace"). Beside any other word it is
     * not: "Schedule Requests", "Disciplinary Action", "Leave Requests".
     */
    if (required.length === 1 && content.some((word) => word !== required[0] && !OPTIONAL_HEADING_WORDS.has(word))) continue;
    /*
     * A HEADING THAT LISTS ALTERNATIVES NAMES THINGS — a cell phone, a smart
     * watch — and the employee's own one ("her phone", "his cell") is that
     * thing, where no other heading has the word.
     */
    const objects =
      alternative && content.length === 2 && required.length === 2
        ? required.filter(
            (word) =>
              !parts.some((other) => other.heading !== heading && other.content.some((printed) => sameAccountWord(word, printed))),
          )
        : [];
    out.push({ heading, required, objects });
  }
  return out;
}

/** Where in these account words the candidate's words are used, as the manager wrote them, or null. */
function usedIn(said: readonly string[], candidate: Candidate): string | null {
  const before = (index: number) => said.slice(Math.max(0, index - 2), index).join(" ");
  const settles = (end: number) => {
    const next = said[end + 1];
    return next === undefined || !SOMETHING_ELSE.has(next);
  };
  for (let start = 0; start < said.length; start += 1) {
    if (!sameAccountWord(said[start]!, candidate.required[0]!)) continue;
    if (BY_MEANS.test(before(start))) continue;
    let at = start;
    let ok = true;
    for (const word of candidate.required.slice(1)) {
      let next = at + 1;
      while (next < said.length && next - at <= 3 && BETWEEN.has(said[next]!) && !sameAccountWord(said[next]!, word)) next += 1;
      if (next >= said.length || !sameAccountWord(said[next]!, word)) {
        ok = false;
        break;
      }
      at = next;
    }
    if (ok && settles(at)) return said.slice(start, at + 1).join(" ");
  }
  for (const object of candidate.objects) {
    for (let index = 1; index < said.length; index += 1) {
      if (!sameAccountWord(said[index]!, object) || !POSSESSIVE.has(said[index - 1]!)) continue;
      if (BY_MEANS.test(before(index - 1))) continue;
      const next = said[index + 1];
      if (next !== undefined && !BETWEEN.has(next) && !/^(?:while|during|when|instead|until|for)$/.test(next)) continue;
      return said[index]!;
    }
  }
  return null;
}

/**
 * Whether an account could describe a section at all: no policy named, and
 * nothing else deciding it (attendance, a late opening, dress code, a conduct
 * incident). Cheap, so a caller can skip reading the manual when it is false.
 */
export function mayDescribeSection(text: string): boolean {
  if (namedPolicies(text).length > 0) return false;
  const reading = readCaPolicy(text);
  if (reading.stated !== null || reading.suggestion !== null || reading.ambiguous !== null) {
    return false;
  }
  return !OWN_BOX.test(text);
}

/**
 * The manual section the manager's account describes, or null. See above:
 * only where no policy was named and nothing else decides it, only where
 * exactly one heading of the manual answers, and only a section the manual
 * titles a Policy.
 */
const describedResultCache = new WeakMap<readonly ManualChunk[], Map<string, NamedManualSection | null>>();

/**
 * WOVEN_TRAINING_CONDUCT_ENABLED (Pau, 6 Nov 2026): Woven acknowledgements or training not completed is the
 * manual's Standards of Conduct section — found the way a ticked box finds it (`groundConductPolicy`), so the
 * card names its heading and page and the Action Plan names it. No manual, or no such section: null, as before.
 */
function wovenWorkSection(text: string, chunks: readonly ManualChunk[] | null): NamedManualSection | null {
  if (!wovenTrainingConductEnabled()) return null;
  const reading = readCaPolicy(text);
  if (!isWovenWorkReading(reading)) return null;
  const grounded = groundConductPolicy({ reading, chunks });
  return grounded.ok ? { phrase: reading.woven ?? "", section: grounded.section, offenseKey: STANDARDS_OF_CONDUCT } : null;
}

export function describedManualSection(input: {
  readonly text: string;
  readonly chunks: readonly ManualChunk[] | null;
}): NamedManualSection | null {
  const woven = wovenWorkSection(input.text ?? "", input.chunks);
  if (woven) return woven;
  const chunks = input.chunks;
  if (!chunks || chunks.length === 0) return null;
  const cleaning = cleaningSection(input.text ?? "", chunks);
  const specific = specificSection(input.text ?? "", chunks);
  /* Two incidents in one account: cleaning leads, and the other is offered beside it, never dropped. */
  if (cleaning) {
    return specific && specific.section.heading !== cleaning.section.heading
      ? { ...cleaning, also: [specific.section, ...(specific.also ?? [])] }
      : cleaning;
  }
  if (specific) return specific;
  let byText = describedResultCache.get(chunks);
  if (!byText) {
    byText = new Map();
    describedResultCache.set(chunks, byText);
  }
  const text = input.text ?? "";
  const cached = byText.get(text);
  if (cached !== undefined) return cached;
  const found = describedHeadings(input);
  /* One heading of the whole manual, and one the manual calls a policy. */
  if (!found || found.size !== 1) {
    byText.set(text, null);
    return null;
  }
  const [heading, phrase] = [...found.entries()][0]!;
  const section = citable(chunks, heading, phrase);
  byText.set(text, section);
  return section;
}

/**
 * POLICY_CLEANING_INCIDENT_ENABLED: cleaning left undone ("the cleaning
 * duties weren't done", "left the beds dirty") is the manual's Care and
 * Cleaning of Equipment and Facilities section, found by its own heading on
 * the pinned manual, and only where exactly one heading answers. Nothing
 * else must decide the policy first: a policy the manager named wins.
 * Off (`cleaningIncidentPhrase` reads nothing), this returns null.
 */
/** "she was not late, but she left the beds dirty": a lateness the manager denies decides nothing here. */
const DENIED_LATENESS = /\b(?:not|never|was ?n[o']?t|wasn't|is ?n[o']?t|isn't)\s+(?:\S+\s+){0,1}?late\b/gi;

function cleaningSection(text: string, chunks: readonly ManualChunk[]): NamedManualSection | null {
  const phrase = cleaningIncidentPhrase(text);
  if (!phrase || !mayDescribeSection(text.replace(DENIED_LATENESS, " "))) return null;
  const headings = [...new Set(manualSectionHeadings(chunks).filter((heading) => /^care and cleaning\b/i.test(heading.trim())))];
  if (headings.length !== 1) return null;
  const section = findManualSection(chunks, headings);
  return section ? { phrase, section, offenseKey: offenseKeyForManualHeading(section.heading) } : null;
}

/**
 * POLICY_SPECIFIC_TOPICS_ENABLED: the incident the manager's words name — no
 * wet floor sign, a long break, a social media post, sexual comments, a pet,
 * theft, a shortage, insubordination, talking badly about coworkers — is the
 * section of the pinned manual `specific-policy-topics.ts` finds for it, and
 * not the model's catch-all. Nothing else must decide the policy first: a
 * policy the manager named wins, and so do attendance, a late opening and
 * dress code. Off, `specificTopicSection` reads nothing and this returns null.
 */
function specificSection(text: string, chunks: readonly ManualChunk[]): NamedManualSection | null {
  const found = specificTopicSection({ text, chunks });
  if (!found || !mayDescribeSection(text)) return null;
  return { phrase: found.phrase, section: found.section, offenseKey: found.offenseKey, also: found.also };
}

const candidateCache = new WeakMap<readonly string[], Candidate[]>();

function cachedCandidates(chunks: readonly ManualChunk[]): Candidate[] {
  const headings = manualSectionHeadings(chunks);
  const cached = candidateCache.get(headings);
  if (cached) return cached;
  const built = candidatesOf(headings);
  candidateCache.set(headings, built);
  return built;
}

/** Every heading the account describes, by its distinctive words — or null where something else decides the policy. */
function describedHeadings(input: {
  readonly text: string;
  readonly chunks: readonly ManualChunk[] | null;
}): Map<string, string> | null {
  if (!input.chunks || input.chunks.length === 0) return null;
  const text = input.text ?? "";
  if (!mayDescribeSection(text)) return null;

  const candidates = cachedCandidates(input.chunks);
  const found = new Map<string, string>();
  for (const sentence of text.matchAll(/[^.!?\n]+[.!?]*/g)) {
    if (/\?\s*$/.test(sentence[0]) || RULE.test(sentence[0])) continue;
    const said = tokens(sentence[0]);
    for (const candidate of candidates) {
      if (found.has(candidate.heading)) continue;
      const phrase = usedIn(said, candidate);
      if (phrase) found.set(candidate.heading, phrase);
    }
  }
  return found;
}

/** A heading the account describes, as the section it cites, when the manual titles it a Policy. */
function citable(chunks: readonly ManualChunk[], heading: string, phrase: string): NamedManualSection | null {
  if (!TITLED_POLICY.test(heading)) return null;
  const section = findManualSection(chunks, [heading]);
  return section ? { phrase, section, offenseKey: offenseKeyForManualHeading(section.heading) } : null;
}

/**
 * ============================================================================
 * TWO POLICIES DESCRIBED: OFFERED, NEVER CHOSEN
 * ============================================================================
 *
 * QA follow-up, 22 Oct 2026 (ported from Ask Bubbles): "scrolling social
 * media on her phone" answers both the Cell Phone/Smart Watch Policy and the
 * Social Media Policy, so `describedManualSection` (rightly) chooses neither
 * — and the draft's own guess, often the catch-all Standards of Conduct,
 * stood with nothing said. Where two or more headings the manual titles a
 * Policy answer the account, these are they, in the manual's order, for the
 * manager to choose between. One Policy heading beside a heading that is not
 * one offers nothing, as before.
 */
export function describedManualChoices(input: {
  readonly text: string;
  readonly chunks: readonly ManualChunk[] | null;
}): NamedManualSection[] | null {
  const found = describedHeadings(input);
  if (!found || found.size < 2) return null;
  const sections = [...found.entries()]
    .map(([heading, phrase]) => citable(input.chunks!, heading, phrase))
    .filter((entry): entry is NamedManualSection => entry !== null);
  if (sections.length < 2) return null;
  return sections.sort((a, b) => a.section.page - b.section.page);
}

/**
 * The boxes whose own section is specific — Tardiness and Absenteeism cite
 * Attendance, Dress Code the Dress Code. A described section never replaces
 * one the draft ticked. The Standards of Conduct is not among them: it is the
 * manual's catch-all ("Failing to follow the policies and procedures of The
 * Company"), and the section the account describes is the policy it means.
 */
export const SPECIFIC_SECTION_BOXES: ReadonlySet<string> = new Set(
  Object.keys(OFFENSE_MANUAL_SECTIONS).filter((key) => key !== "standards_of_conduct"),
);
