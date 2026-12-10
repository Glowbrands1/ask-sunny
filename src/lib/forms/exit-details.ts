import {
  exitIntakeFixEnabled,
  exitShortcutWordsEnabled,
  exitStatedOnlyEnabled,
  exitTerminationStatedEnabled,
  resignMethodFollowupEnabled,
  fieldLabelNotAQuestionEnabled,
  exitTypoWordsEnabled,
  exitAddressBareLabelEnabled,
  exitMethodVerbalToldEnabled,
  exitReasonForPhraseEnabled,
} from "@/lib/config/chat-quality-flags";
import { ADDRESS_LABEL, ADDRESS_THROUGH_ZIP, ADDRESS_TO_END, BARE_ADDRESS_LABEL, STREET_SHAPE } from "./address-spans";

import { JOIN } from "./bounded-context";
import { editDistance } from "./typo-match";
import { isQuestion } from "./employment-change";
import { EXIT_DETAIL_FIELDS, EXIT_NOTICE_GROUP, EXIT_TYPE_GROUP } from "./exit-library";
import {
  EXIT_DERIVED_KEYS,
  exitFactValues,
  JOB_ABANDONED,
  NO_CALL_FOR_SHIFT,
  readExitFacts,
  type ExitFacts,
} from "./exit-facts";

/**
 * ============================================================================
 * THE EXIT FORM'S DETAILS LINES, READ FROM WHAT THE MANAGER SAID
 * ============================================================================
 *
 * HR asked (28 Sep 2026) for the Details section to state how and why the
 * employee left, whether store items and the salon key came back, whether a
 * payroll deduction applies, whether they are dropped to minimum wage and
 * forfeit the bonus, and whether they may be rehired. A manager usually says
 * most of that in the conversation already — "she texted me Sunday that she
 * was quitting because she's moving, she dropped off her key but still has
 * her shirts, and I wouldn't rehire her" — and asking again is the
 * interrogation nobody wants.
 *
 * SO THIS READS THE MANAGER'S OWN WORDS, DETERMINISTICALLY, the way
 * `exit-facts.ts` reads the dates. The answers land in `manager` fields the
 * model can never write, through `applyStatedFacts` (empty fields only) or,
 * after the form exists, as the manager's own correction. Nothing here is
 * inferred from anything else: a key that was not mentioned is not "returned",
 * a bonus nobody discussed is not "kept", and a reason nobody gave is not
 * written. What is not found stays blank and is asked for.
 *
 * THE RULE IS STILL "CLEAR OR NOTHING", WITH ONE ADDITION: THE LATER TURN WINS.
 * The conversation arrives as the manager's turns joined by `JOIN`, oldest
 * first. Each turn is read on its own, and a later turn that answers the same
 * question replaces the earlier one — "actually she did bring the key back"
 * is a correction, not a contradiction. Two answers to one question in the
 * SAME turn are an ambiguity: blank, and asked.
 *
 * A QUESTION ANSWERS NOTHING. "Is she eligible for rehire?" is a sentence
 * ending in "?", and is skipped whole.
 */

export type YesNo = "yes" | "no";

/** The yes/no groups the Details section states, by stored key. */
export const EXIT_ANSWER_KEYS = [
  "store_items_returned",
  "salon_key_returned",
  "payroll_deduction_applicable",
  "dropped_to_minimum_wage",
  "forfeit_bonus",
  "eligible_for_rehire",
] as const;

export type ExitAnswerKey = (typeof EXIT_ANSWER_KEYS)[number];

export type ExitDetailAmbiguity =
  /** The same question answered both ways in one turn. */
  | { kind: "answer_conflict"; key: ExitAnswerKey };

export interface ExitDetails {
  /** From `exit-facts.ts`: a quitting date, or the date notice was given. */
  resignationDate: string | null;
  /** "Text message", "Phone call and email", "No call/no show". */
  resignationMethod: string | null;
  /** The manager's words for why, or "No reason given." when they said so. */
  resignationReason: string | null;
  /**
   * The Permanent Address as the manager typed it ("123 Main St, Lawrence, KS
   * 66044"). Read only with EXIT_INTAKE_FIX_ENABLED; null otherwise.
   */
  permanentAddress?: string | null;
  answers: Partial<Record<ExitAnswerKey, YesNo>>;
  ambiguities: ExitDetailAmbiguity[];
}

/**
 * Every key this module fills. The allow-list `applyStatedFacts` and the chat
 * correction are given for the exit form — never an inference from a label.
 */
export const EXIT_STATED_KEYS: ReadonlySet<string> = new Set([
  EXIT_DETAIL_FIELDS.resignationDate,
  EXIT_DETAIL_FIELDS.resignationMethod,
  EXIT_DETAIL_FIELDS.resignationReason,
  ...EXIT_ANSWER_KEYS,
]);

/** The form's Permanent Address line (`exit-library.ts`), a `manager` field. */
export const EXIT_PERMANENT_ADDRESS_KEY = "permanent_address";

/**
 * The keys a manager's stated facts may fill on a created exit draft. With
 * EXIT_INTAKE_FIX_ENABLED, also the Permanent Address the manager typed
 * (`readPermanentAddress`) — still never one the model wrote, which the
 * drafting route drops whatever this says. Off, `EXIT_STATED_KEYS`.
 */
export function exitStatedKeys(): ReadonlySet<string> {
  return exitIntakeFixEnabled() ? new Set([...EXIT_STATED_KEYS, EXIT_PERMANENT_ADDRESS_KEY]) : EXIT_STATED_KEYS;
}

/* ------------------------------------------------------------ the words -- */

function normalize(text: string): string {
  return (text ?? "").replace(/[‘’‛]/g, "'").replace(/[“”]/g, '"');
}

/** A negation close enough before a word to reverse it. */
const NEGATION = String.raw`(?:not|never|no|none|nothing|without|ineligible|did ?n[o']?t|didn't|does ?n[o']?t|doesn't|don't|do not|has ?n[o']?t|hasn't|have ?n[o']?t|haven't|is ?n[o']?t|isn't|was ?n[o']?t|wasn't|were ?n[o']?t|weren't|won't|will not|wouldn't|would not|can't|cannot|shouldn't|should not|failed to|refused to|still has|still have|kept|keeping|keeps)`;
const NEGATED_BEFORE = new RegExp(String.raw`\b${NEGATION}\s+(?:\w+\s+){0,3}$`);
const NEGATION_ANYWHERE = new RegExp(String.raw`\b${NEGATION}\b`);

/**
 * Whether the words before `index` in `clause` negate what is at `index`.
 *
 * Close negation ("didn't return her key") and negation carried across "or"
 * ("won't be dropped to minimum wage or forfeit her bonus").
 */
function negatedAt(clause: string, index: number): boolean {
  const before = clause.slice(0, index);
  if (NEGATED_BEFORE.test(before)) return true;
  /*
   * "Won't be dropped to minimum wage or forfeit her bonus": the negation
   * covers both halves. `clauses` has already cut at every "and" that starts
   * a new subject or auxiliary, so one left inside a clause shares the verb
   * before it — and so shares its negation.
   */
  const joined = Math.max(before.lastIndexOf(" or "), before.lastIndexOf(" and "));
  return joined >= 0 && NEGATION_ANYWHERE.test(before.slice(0, joined));
}

/** Sentences, with every question dropped whole. */
function statements(turn: string): string[] {
  const out: string[] = [];
  for (const match of turn.matchAll(/[^.!?\n]+[.!?]*/g)) {
    const sentence = match[0].trim();
    if (sentence === "" || /\?\s*$/.test(sentence)) continue;
    out.push(sentence.toLowerCase());
  }
  return out;
}

/**
 * A sentence cut where a new fact begins: at commas, semicolons and "but",
 * and at "and"/"so" when a new subject or fact follows. "Or" is deliberately
 * NOT a boundary — negation distributes over it.
 */
function clauses(sentence: string): string[] {
  return sentence
    .split(
      /\s*,\s*|\s*;\s*|\s+but\s+|\s+(?:and|so|also|plus)\s+(?=(?:she|he|they|her|his|their|the|i|we|payroll|no|not|is|isn't|was|wasn't|will|won't|would|wouldn't|should|shouldn't|did|didn't|has|hasn't|returned|kept|still|eligible)\b)/,
    )
    .map((part) => part.trim())
    .filter(Boolean);
}

/* -------------------------------------------------- returned, or not -- */

type Reading = YesNo | "conflict" | undefined;

/** Folds a new answer into what this turn has said so far. */
function add(current: Reading, next: YesNo | undefined): Reading {
  if (next === undefined) return current;
  if (current === undefined) return next;
  return current === next ? current : "conflict";
}

function flip(reading: Reading): YesNo | undefined {
  return reading === "yes" ? "no" : reading === "no" ? "yes" : undefined;
}

const RETURN_VERB =
  /\b(?:returned|return|returns|returning|turned in|turn in|turns in|brought back|bring back|brings back|gave back|give back|gives back|given back|handed in|handed back|hand in|hand back|dropped off|drop off|drops off)\b/g;
const KEPT_VERB =
  /\b(?:still has|still have|kept|keeping|keeps|left with|walked off with|took off with|never gave back|has yet to return|hasn't given back|has not given back)\b/g;
const ITEM = /\b(?:store items?|items?|uniforms?|shirts?|polos?|name ?tags?|badges?|aprons?)\b/;
const KEY = /\bkeys?\b/;
const EVERYTHING = /\b(?:everything|all (?:of )?(?:her|his|their|the) (?:stuff|things|property|belongings))\b/;
/** Where a verb's object stops: an exception names what was NOT covered. */
const EXCEPT = /\b(?:except|besides|other than|apart from|minus|but)\b/;

interface Returns {
  items: Reading;
  key: Reading;
}

/**
 * EXIT_STATED_ONLY_ENABLED (QA, 5 Nov 2026, a termination letter pasted for an exit form): a return verb states a
 * key or an item came back only when it says it HAPPENED. Not after a modal or "to" ("you would turn in your keys",
 * "will return", "needs to return"), not after "please", and not as a base-form verb opening its clause ("Return
 * your salon keys … today") — an instruction or a condition. "Returned her key" and "dropped off her key" still do.
 */
function returnHappened(clause: string, match: RegExpMatchArray): boolean {
  const before = clause.slice(0, match.index ?? 0);
  if (/\b(?:would|will|wo|should|shall|must|can|could|might|may|to|please|gonna)\s+(?:not\s+|also\s+|still\s+)?$/i.test(before)) return false;
  const base = /^(?:return|turn in|bring back|give back|hand in|hand back|drop off)$/i.test(match[0]);
  return !(base && /^\s*(?:and\s+|also\s+|then\s+)?$/i.test(before));
}

/**
 * What a clause says came back, and what did not.
 *
 *   verb … object        "returned her key and shirts", "didn't turn in her key"
 *   noun … was returned  "the key was returned", "items weren't returned"
 *   still has / kept     "she still has the key", "kept her uniform"
 *   everything           "returned everything except the key"
 *   the form's words     "store items returned: no", "key - yes"
 */
function returnsIn(clause: string): Returns {
  let items: Reading;
  let key: Reading;

  const objects = (verb: RegExp, polarity: (at: number) => YesNo, done?: (match: RegExpMatchArray) => boolean) => {
    for (const match of clause.matchAll(verb)) {
      if (done && !done(match)) continue;
      const at = match.index ?? 0;
      let object = clause.slice(at + match[0].length, at + match[0].length + 80);
      const exception = EXCEPT.exec(object);
      const excepted = exception ? object.slice(exception.index) : "";
      if (exception) object = object.slice(0, exception.index);
      const answer = polarity(at);
      const all = EVERYTHING.test(object);
      if (ITEM.test(object) || all) items = add(items, answer);
      if (KEY.test(object) || (all && !KEY.test(excepted))) key = add(key, answer);
      if (all && KEY.test(excepted)) key = add(key, flip(answer));
    }
  };
  objects(RETURN_VERB, (at) => (negatedAt(clause, at) ? "no" : "yes"), exitStatedOnlyEnabled() ? (match) => returnHappened(clause, match) : undefined);
  objects(KEPT_VERB, () => "no");

  // EXIT_SHORTCUT_WORDS_ENABLED: "$25 will be payroll deducted for salon key" — a key is deducted for only when it did not come back.
  if (exitShortcutWordsEnabled()) {
    const deducted = /\bdeduct(?:ed|ing|ion|ions)?\b[^.;!?\n]{0,40}?\bfor\s+(?:the\s+|her\s+|his\s+|their\s+)?(?:store\s+|salon\s+)?keys?\b/.exec(clause);
    if (deducted && !negatedAt(clause, deducted.index)) key = add(key, "no");
  }

  const passive =
    /\b(store items?|items?|uniforms?|shirts?|polos?|name ?tags?|badges?|aprons?|keys?)\b(?:\s+\w+){0,2}?\s+(?:(?:was|were|has been|have been|got|is|are|been|wasn't|weren't|hasn't been|haven't been|isn't|aren't)\s+)?(?:all\s+|also\s+)?(not\s+|never\s+)?(?:returned|turned in|brought back|given back|handed in|dropped off)\b/g;
  for (const match of clause.matchAll(passive)) {
    const negated =
      Boolean(match[2]) || /n't\b|\bnot\b|\bnever\b/.test(match[0]) || negatedAt(clause, match.index ?? 0);
    const answer: YesNo = negated ? "no" : "yes";
    if (KEY.test(match[1]!)) key = add(key, answer);
    else items = add(items, answer);
  }

  const labelled =
    /\b(store items?|items?|uniforms?|keys?|salon key)(?:\s+(?:were|was))?(?:\s+returned)?(?:\s*[:=–—-]\s*(yes|no|y|n)\b|\s+(yes|no|y|n)\s*$)/g;
  for (const match of clause.matchAll(labelled)) {
    match[2] ??= match[3];
    const answer: YesNo = match[2]!.startsWith("y") ? "yes" : "no";
    if (KEY.test(match[1]!)) key = add(key, answer);
    else items = add(items, answer);
  }

  return { items, key };
}

/**
 * "Returned her items but not her key": the elliptical half has no verb of
 * its own, so it answers the opposite of the clause before it.
 */
function elliptical(clause: string, noun: RegExp): boolean {
  return new RegExp(String.raw`^not\s+(?:the\s+|her\s+|his\s+|their\s+|any\s+)?(?:salon\s+|store\s+)?${noun.source}`).test(clause);
}

/**
 * "Returned her store items and her key": `clauses` cuts before "her key",
 * which then has no verb of its own and shares the one before it.
 */
function sharedVerb(clause: string, noun: RegExp): boolean {
  return new RegExp(
    String.raw`^(?:(?:her|his|their|the|all|any|of|also)\s+)*(?:salon\s+|store\s+|front\s+door\s+)?${noun.source}\s*(?:too|as well|also)?\s*[.!]*$`,
  ).test(clause);
}

/* -------------------------------------------------- the other answers -- */

/** "payroll deduction: yes", "rehire - no", "bonus = n". */
function labelledAnswer(clause: string, label: RegExp): YesNo | undefined {
  const match =
    new RegExp(String.raw`(?:${label.source})[^:=\-–—,;]{0,20}?\s*[:=–—-]\s*(yes|no|y|n)\b`).exec(clause) ??
    // Without a colon only as the whole clause: "rehire yes", "min wage no".
    new RegExp(String.raw`^(?:${label.source})\s+(yes|no|y|n)\s*$`).exec(clause);
  if (!match) return undefined;
  return match[match.length - 1]!.startsWith("y") ? "yes" : "no";
}

/**
 * THE KEY'S $25 IS NOT THE PAYROLL DEDUCTION QUESTION. "She'll be deducted
 * $25 for the key" is already what the Salon Key line says; the form's "Is
 * Payroll Deduction applicable?" may cover more than the key, so a sentence
 * about deducting FOR THE KEY answers only the key line (via `returnsIn`, if
 * it says whether the key came back) and never this one.
 */
const KEY_DEDUCTION = /\bkeys?\b|\$\s?25\b|\b25 dollars\b/;

function payrollDeduction(clause: string, sentence: string): Reading {
  const labelled = labelledAnswer(clause, /\bpayroll(?: deduction)?|\bdeduction/);
  if (labelled) return labelled;
  // About the key: it names the key or the $25, or it deducts with no object of
  // its own right after a clause about the key ("…kept the key, so she'll be deducted").
  if (
    KEY_DEDUCTION.test(clause) ||
    (KEY.test(sentence) && /\bdeduct(?:ed|ion)?(?:\s+for it)?\s*[.!]*$/.test(clause))
  ) {
    return undefined;
  }
  if (/\bno (?:payroll )?deductions?\b|\bnothing to deduct\b/.test(clause)) return "no";
  // "payroll" alone is usually the department — "notify payroll".
  const match = /\b(?:payroll deduct(?:ed|ion|ions)?|deduct(?:ed|ing|s|ion|ions)?)\b/.exec(clause);
  if (!match) return undefined;
  /*
   * QA item 17 (20 Nov 2026; the production audit's exit form): "payroll deduct no apply" was read as Yes. "no apply" /
   * "no applicable" and "payroll deduct: no" / "payroll deduct no" answer No, as "not apply" did.
   */
  if (/\b(?:not|n't|no)\s+(?:be\s+)?(?:appl(?:y|ies|icable)|needed|required|necessary)\b|\bn\/a\b/.test(clause)) {
    return "no";
  }
  if (/\bdeduct(?:ed|ion|ions)?\s*[:=-]?\s*no\b(?!\s+(?:more|longer|later)\b)/.test(clause)) return "no";
  return negatedAt(clause, match.index) ? "no" : "yes";
}

function minimumWage(clause: string): Reading {
  const labelled = labelledAnswer(clause, /\bmin(?:imum|\.)?\s*wage/);
  if (labelled) return labelled;
  const match = /\bmin(?:imum|\.)?\s*wage\b/.exec(clause);
  // EXIT_SHORTCUT_WORDS_ENABLED: "drop wage", "dropped her pay" — the form's shortcut for dropping to minimum wage.
  if (!match && exitShortcutWordsEnabled()) {
    const dropped = /\b(?:drop|dropped|dropping|drops|reduce|reduced|reduces|lower|lowered)\s+(?:her\s+|his\s+|their\s+|the\s+)?(?:wage|wages|pay|rate)\b/.exec(clause);
    if (dropped) return negatedAt(clause, dropped.index) ? "no" : "yes";
  }
  if (!match) return undefined;
  const before = clause.slice(0, match.index);
  // "drop her to minimum wage", "dropped to min wage", "paid minimum wage"
  const verb =
    /\b(?:drop|dropped|dropping|drops|reduce|reduced|reduces|reducing|lower|lowered|go|goes|going|paid|pay|bump|bumped|move|moved|moves)\b[^,;]{0,30}$/.exec(before);
  if (verb) return negatedAt(clause, verb.index) ? "no" : "yes";
  if (/\b(?:no|not)\s+$/.test(before)) return "no";
  const after = clause.slice(match.index + match[0].length);
  if (/^\s*(?:does ?n[o']?t|doesn't|won't|will not)\s+apply\b/.test(after)) return "no";
  if (/^\s*(?:applies|will apply|is applicable)\b/.test(after)) return "yes";
  return undefined;
}

function bonusForfeited(clause: string): Reading {
  const labelled = labelledAnswer(clause, /\bbonus(?: forfeit(?:ure)?)?|\bforfeit(?:ure)?/);
  if (labelled) return labelled;
  if (/\bno bonus forfeit(?:ure)?\b/.test(clause)) return "no";
  const match = /\bbonus(?:es)?\b/.exec(clause);
  if (!match) return undefined;
  const before = clause.slice(0, match.index);
  const filler = String.raw`(?:\s+(?:her|his|their|the|any|a|of|all|quarterly|monthly|retention|sales|last|final))*\s*$`;
  const lose = new RegExp(String.raw`\b(?:forfeit|forfeits|forfeited|forfeiting|lose|loses|losing|lost|give up|gives up|no)\b${filler}`).exec(before);
  if (lose) return negatedAt(clause, lose.index) ? "no" : "yes";
  const keep = new RegExp(String.raw`\b(?:keep|keeps|kept|keeping|get|gets|getting|receive|receives|receiving|earned|earns|still gets)\b${filler}`).exec(before);
  // "keeps her bonus" is not forfeiting it; "won't get her bonus" is.
  if (keep) return negatedAt(clause, keep.index) ? "yes" : "no";
  const passive = /^\s*(?:is|was|will be|would be)\s+(not\s+)?(forfeited|lost|paid|kept)\b/.exec(
    clause.slice(match.index + match[0].length),
  );
  if (passive) {
    const lost = passive[2] === "forfeited" || passive[2] === "lost";
    return lost !== Boolean(passive[1]) ? "yes" : "no";
  }
  return undefined;
}

/** A negation directly before a rehire cue, with only auxiliaries between. */
const REHIRE_NEGATED_BEFORE =
  /\b(?:not|never|no longer|isn't|aren't|wasn't|weren't|won't|wouldn't|can't|cannot|shouldn't|don't|doesn't)\s+(?:(?:be|ever|currently|really|actually|definitely|going to be|gonna be|to be)\s+)*$/;

function rehireEligible(clause: string): Reading {
  const labelled = labelledAnswer(clause, /\b(?:eligible for )?re-?hire(?: eligib(?:le|ility))?/);
  if (labelled) return labelled;
  let reading: Reading;
  for (const match of clause.matchAll(/\b(?:re-?hir(?:e|ed|able|ing)|hire (?:her|him|them) back)\b/g)) {
    const at = match.index ?? 0;
    const before = clause.slice(0, at);
    if (/\bineligible\b[^,;]{0,25}$/.test(before)) {
      reading = add(reading, "no");
      continue;
    }
    if (/\b(?:not|never|no|dnr|don't|won't|wouldn't|can't|shouldn't)\s+$/.test(before)) {
      reading = add(reading, "no");
      continue;
    }
    const cue = /\b(?:eligible|ok|okay|fine|good|able|can|could|would|will|may|should)\b[^,;]{0,25}$/.exec(before);
    if (cue) {
      /*
       * "would not rehire", "is eligible for rehire" / "is not eligible for
       * rehire". The negation must sit RIGHT before the cue: in "payroll
       * deduction does not apply eligible for rehire" — one fact per line, run
       * together — the "not" belongs to the deduction, and reading it here put
       * "not eligible for rehire" on the form of somebody who is.
       */
      const negated =
        REHIRE_NEGATED_BEFORE.test(before.slice(0, cue.index)) ||
        /\b(?:not|never)\b|n't\b/.test(before.slice(cue.index));
      reading = add(reading, negated ? "no" : "yes");
      continue;
    }
    // "rehirable", "not rehirable"
    if (/able$/.test(match[0])) reading = add(reading, negatedAt(clause, at) ? "no" : "yes");
  }
  return reading;
}

/* ---------------------------------------------------- how, and why -- */

const METHODS: { label: string; pattern: RegExp }[] = [
  { label: "No call/no show", pattern: /\bno[\s-]*call[\s,/&-]*(?:and\s+)?no[\s-]*show(?:ed|s)?\b|\bncns\b/g },
  { label: "Voicemail", pattern: /\bvoice ?mail\b/g },
  {
    label: "Text message",
    pattern:
      /\b(?:texted|texting|text message|text msg|via text|by text|over text|in a text|sent (?:me |us |her |him )?a text|text(?:s)? (?:me|us|her|him))\b|\bsms\b/g,
  },
  {
    label: "Phone call",
    pattern:
      /\b(?:phone call|over the phone|by phone|on the phone|phoned|called (?:me|us|the (?:salon|store|shop)|(?:her|his|their) (?:sd|asd|dm|manager|salon director))|called in to (?:quit|resign|say)|(?:then|and|also) called)\b/g,
  },
  { label: "Email", pattern: /\be-?mail(?:ed|s)?\b/g },
  { label: "In person", pattern: /\b(?:in person|face[- ]to[- ]face|to my face|came in (?:and|to) (?:quit|resign|tell))\b/g },
  { label: "Written letter", pattern: /\b(?:resignation letter|letter of resignation|in writing|written resignation|wrote a letter|handed (?:me |in )?a letter)\b/g },
  { label: "Walked out", pattern: /\bwalked\s+(?:out|off)\b/g },
  /*
   * WOVEN, the company's messaging app — "sent the message via Woven",
   * "messaged management her resignation on woven". Only with a word that
   * makes Woven the channel: "she missed the Woven deadline" names no method.
   */
  {
    label: "Woven message",
    pattern:
      /\b(?:via|through|over|by) woven\b|\bwoven (?:message|msg|chat|dm)\b|\b(?:messaged|sent|wrote|posted)\b[^.;!?\n]{0,40}?\b(?:on|in) woven\b/g,
  },
];

function methodsIn(turn: string): string[] {
  const found: string[] = [];
  for (const sentence of statements(turn)) {
    // EXIT_INTAKE_FIX_ENABLED: "she did not call in for her last two shifts" (`NO_CALL_FOR_SHIFT`).
    if (exitIntakeFixEnabled() && NO_CALL_FOR_SHIFT.test(sentence) && !found.includes("No call/no show")) {
      found.push("No call/no show");
    }
    // EXIT_SHORTCUT_WORDS_ENABLED: "abandoned job", "job abandonment" — No call/no show, as Pau decided (29 Oct 2026).
    if (exitShortcutWordsEnabled() && JOB_ABANDONED.test(sentence) && !negatedAt(sentence, sentence.search(JOB_ABANDONED)) && !found.includes("No call/no show")) {
      found.push("No call/no show");
    }
    // EXIT_SHORTCUT_WORDS_ENABLED: "called to quit", "called me and quit" — the phone was the channel.
    if (
      exitShortcutWordsEnabled() &&
      /\bcalled\s+(?:me\s+|us\s+|in\s+)?(?:to|and)\s+(?:quit|resign(?:ed)?|said (?:she|he|they) (?:quit|was quitting|is quitting))\b/.test(sentence) &&
      !/\bsick\b/.test(sentence) &&
      !found.includes("Phone call")
    ) {
      found.push("Phone call");
    }
    for (const method of METHODS) {
      for (const match of sentence.matchAll(method.pattern)) {
        if (negatedAt(sentence, match.index ?? 0)) continue;
        // "called in sick" is not a resignation.
        if (method.label === "Phone call" && /\bsick\b/.test(sentence)) continue;
        if (!found.includes(method.label)) found.push(method.label);
      }
    }
  }
  if (resignMethodFollowupEnabled()) addVerbal(turn, found);
  if (exitMethodVerbalToldEnabled()) addVerbalTold(turn, found);
  // "Emailed her resignation letter" is one email, not an email and a letter.
  if (found.includes("Email")) return found.filter((label) => label !== "Written letter");
  return found;
}

/*
 * ============================================================================
 * "SHE TOLD ME VERBALLY" — RESIGN_METHOD_FOLLOWUP_ENABLED
 * ============================================================================
 *
 * Pau's decision (25 Oct 2026): How Employee Resigned is filled only when the
 * manager's words name the method, and a follow-up in chat fills the open
 * form's line. "By text", "via email" and "texted me" were already read;
 * "verbally" and "verbal notice / resignation" were not, and the line stayed
 * blank. Read only as the resignation's channel: "verbal warning" is a
 * Corrective Action level, never a method. A more exact spoken channel the
 * manager also named ("in person", "phone call") is kept instead of "Verbal".
 */
const VERBAL = /\bverbally\b|\bverbal\s+(?:resignation|notice|two weeks)\b/g;

function addVerbal(turn: string, found: string[]): void {
  if (found.includes("Verbal") || found.includes("In person") || found.includes("Phone call")) return;
  for (const sentence of statements(turn)) {
    for (const match of sentence.matchAll(VERBAL)) {
      if (negatedAt(sentence, match.index ?? 0)) continue;
      found.push("Verbal");
      return;
    }
  }
}

/*
 * ============================================================================
 * "SHE TOLD HER SALON MANAGER <B> SHE QUITS" — EXIT_METHOD_VERBAL_TOLD_ENABLED
 * ============================================================================
 *
 * A district manager's report (7 Dec 2026): the person told someone, out loud, that they quit, and How Employee Resigned
 * stayed blank ("verbally" was the only spoken word read). "told <someone> (that) she quits / was quitting / is
 * resigning" and "said she quits" are a spoken resignation: "Verbal". Never when the words between say it went another
 * way ("told me in a text she quits"), and a more exact spoken channel the manager also named (in person, phone call) is
 * kept instead.
 */
const SHE_QUITS = String.raw`(?:that\s+)?(?:she|he|they)\s*(?:quits?|resign(?:s|ed)?|(?:'s|'re|\s+is|\s+are|\s+was|\s+were)\s+(?:quitting|resigning|leaving|done)|(?:\s+(?:would|will)\s+be|\s+was\s+going\s+to\s+be)\s+(?:quitting|resigning))\b`;
const TOLD_QUITS = new RegExp(String.raw`\b(?:told|tells|telling)\s+((?:[^.;!?\n]{1,60}?\s+)?)${SHE_QUITS}|\b(?:said|says)\s+()${SHE_QUITS}`, "g");
const OTHER_CHANNEL = /\b(?:text|texted|txt|e-?mail|voice ?mail|letter|writing|woven|message|messaged|dm|call|called|phone)\b/;

function addVerbalTold(turn: string, found: string[]): void {
  if (found.includes("Verbal") || found.includes("In person") || found.includes("Phone call")) return;
  for (const sentence of statements(turn)) {
    for (const match of sentence.matchAll(TOLD_QUITS)) {
      if (negatedAt(sentence, match.index ?? 0)) continue;
      if (OTHER_CHANNEL.test(match[1] ?? match[2] ?? "")) continue;
      found.push("Verbal");
      return;
    }
  }
}

/** "Text message and phone call", "Email, text message and phone call". */
function joinMethods(methods: string[]): string | null {
  if (methods.length === 0) return null;
  const [first, ...rest] = methods;
  const tail = rest.map((method) => method.charAt(0).toLowerCase() + method.slice(1));
  if (tail.length === 0) return first!;
  return `${[first, ...tail.slice(0, -1)].join(", ")} and ${tail[tail.length - 1]}`;
}

const NO_REASON =
  /\b(?:no reason(?: (?:was )?(?:given|provided|stated))?|did ?n[o']?t (?:give|say|tell (?:me|us)|share|provide)(?: (?:me|us))?(?: (?:a|any|the))? (?:reason|why)|didn't tell (?:me|us) why|without (?:giving )?(?:a |any )?reason|reason (?:is |was )?(?:unknown|not given)|(?:she|he|they) (?:wouldn't|would not) say why)\b/;

const LEAVING = String.raw`(?:quit|quits|quitting|resign(?:ed|s|ing)?|left|leaving|leaves|walked (?:out|off)|put in (?:her|his|their) (?:notice|two weeks)|gave (?:her |his |their )?(?:notice|two weeks(?: notice)?))`;

/** Where a reason stops: the next fact, not a comma inside the reason. */
const NEXT_FACT = String.raw`(?:she|he|they|her|his|their|last|returned|didn't|did|kept|still|payroll|no|not|is|was|we|i|please|can|the (?:key|store|items))\b`;
/**
 * The other Details facts, which end a reason even with no punctuation before
 * them: "Resigning to pursue other career options Store items returned payroll
 * deduction does not apply" is a reason followed by two answers, not one long
 * reason.
 */
const FACT_START = String.raw`(?:store items?|salon key|(?:her|his|their|the) keys?\s+(?:was|were|returned|not)|items?\s+(?:were\s+|was\s+)?(?:not\s+)?returned|keys?\s+(?:was\s+|were\s+)?(?:not\s+)?returned|(?:no\s+)?payroll|(?:not\s+|in)?eligible for re-?hire|re-?hire\b|last day|min(?:imum|\.)?\s*wage)`;
const REASON_END = new RegExp(
  String.raw`\s*(?:[.;!?\n]|,\s*(?:and\s+|but\s+|so\s+)?(?=${NEXT_FACT})|\s+(?:and|but|so)\s+(?=${NEXT_FACT}))|\s+(?=${FACT_START})`,
);

/** Each opening, and whether the words it matched belong to the reason. */
const REASON_START: { pattern: RegExp; keep: boolean }[] = [
  {
    pattern: /\breason(?:\s+(?:for|she|he|they)\s+(?:leaving|quitting|resigning|resignation|left|quit|resigned|gave))?(?:\s+given)?\s*(?:was|is|:|-|–|—)\s*/,
    keep: false,
  },
  { pattern: new RegExp(String.raw`\b${LEAVING}\b[^.;!?\n]{0,60}?\b(?:because(?: of)?|cause|cuz|bc|due to)\s+`), keep: false },
  { pattern: new RegExp(String.raw`\b${LEAVING}\s+(?=to\s+(?:go|move|attend|start|focus|take|work|care|be|pursue|return|finish)\b)`), keep: false },
  { pattern: new RegExp(String.raw`\b${LEAVING}\s+for\s+(?=(?:a|another|a new|a better|a different|personal|family|health|medical)\b)`), keep: false },
  { pattern: /\b(?:she|he|they)(?:'s|'re| is| are| was| were)\s+(?:moving|relocating|going back to school|going to school|pregnant)\b/, keep: true },
  { pattern: /\b(?:she|he|they)\s+(?:got|found|took|accepted)\s+(?:a|another|a new|a better|a different|a full[- ]time)\s+(?:job|position)\b/, keep: true },
  { pattern: /\bpersonal reasons\b/, keep: true },
];

/*
 * EXIT_REASON_FOR_PHRASE_ENABLED (a district manager's report, 7 Dec 2026): "quit for better pay" — after "quit for", a
 * word that starts a reason, never a name ("for Dana"), a pronoun ("for her") or a time ("for today", "for 2 weeks").
 */
const REASON_FOR_PHRASE: { pattern: RegExp; keep: boolean } = {
  pattern: new RegExp(
    String.raw`\b${LEAVING}\s+for\s+(?=(?:better|more|higher|bigger|less|fewer|other|personal|family|health|medical|mental|school|college|childcare|child care|pay|money|scheduling|schedule|transportation)\b)`,
  ),
  keep: false,
};

/*
 * ============================================================================
 * "EDIT THE REASON FOR RESIGNATION TO: GOING BACK TO SCHOOL"
 * ============================================================================
 *
 * Sibling app's live QA (25 Oct 2026): the open exit card came back with the old reason.
 * "Reason … is / was / :" was read; "reason … to: …", "reason should be …"
 * and "reason is now …" — how a manager asks for the line to be changed —
 * were not, so the earlier turn's reason stood. The later turn wins once it
 * is read. Only with EXIT_INTAKE_FIX_ENABLED.
 */
const REASON_EDIT: { pattern: RegExp; keep: boolean } = {
  pattern:
    /\breason(?:\s+for\s+(?:(?:her|his|their|the)\s+)?(?:leaving|quitting|resigning|resignation))?\s+(?:to(?:\s+(?:be|say|read))?|should\s+(?:be|say|read)|is\s+now|now(?:\s+is)?)\s*(?:[:=\-–—]\s*)?/,
  keep: false,
};

function reasonIn(turn: string): string | null {
  /*
   * LINE BREAKS ARE KEPT. A manager who types one fact per line — "Resigning
   * to pursue other career options" then "Store items returned" — has ended
   * the reason at the line, and `REASON_END` stops there. Collapsing them too
   * ran the reason into every line after it.
   */
  const text = turn.replace(/[^\S\n]+/g, " ");
  const lower = text.toLowerCase();
  if (NO_REASON.test(lower)) return "No reason given.";
  const starts = [...(exitIntakeFixEnabled() ? [REASON_EDIT] : []), ...REASON_START, ...(exitReasonForPhraseEnabled() ? [REASON_FOR_PHRASE] : [])];
  for (const { pattern, keep } of starts) {
    const match = pattern.exec(lower);
    if (!match) continue;
    const from = keep ? match.index : match.index + match[0].length;
    // A question about the reason is not one.
    const close = /[.!?\n]/.exec(text.slice(from));
    if (close && text[from + close.index] === "?") continue;
    const rest = text.slice(keep ? from : from, text.length);
    const searchFrom = keep ? match[0].length : 0;
    const stop = REASON_END.exec(rest.slice(searchFrom).toLowerCase());
    const raw = rest
      .slice(0, stop ? searchFrom + stop.index : rest.length)
      .trim()
      .replace(/^(?:of|for)\s+/i, "")
      .replace(/[,\s]+$/g, "");
    if (raw.split(/\s+/).length < 2 && !/^(?:school|family|health|childcare|transportation|pay|scheduling|moving)$/i.test(raw)) {
      continue;
    }
    return sentence(raw);
  }
  return null;
}

/** "she's moving to Denver" → "She's moving to Denver." */
function sentence(text: string): string {
  const trimmed = text.trim().slice(0, 200);
  const capital = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!]$/.test(capital) ? capital : `${capital}.`;
}

/* ---------------------------------------------------- the address -- */

/*
 * ============================================================================
 * "PERMANENT ADDRESS 123 MAIN ST, LAWRENCE, KS 66044"
 * ============================================================================
 *
 * Sibling app's live QA (25 Oct 2026): the manager typed the address and the card listed
 * Permanent Address as blank. Read only after the words "permanent address"
 * (or "home / mailing address", or "address" alone with "is" or a colon), and
 * only when it starts with a street number: through a ZIP code where there
 * is one, else to the end of the sentence. Never guessed from anything else.
 * Only with EXIT_INTAKE_FIX_ENABLED.
 */
/* The address shape lives in `address-spans.ts`, shared with the salon readers that leave an address out. */

function addressIn(turn: string): string | null {
  for (const match of turn.matchAll(ADDRESS_LABEL)) {
    const rest = turn.slice((match.index ?? 0) + match[0].length);
    const found = ADDRESS_THROUGH_ZIP.exec(rest) ?? ADDRESS_TO_END.exec(rest);
    if (found) return found[0].replace(/[\s,]+$/g, "").replace(/\s+/g, " ");
  }
  /* EXIT_ADDRESS_BARE_LABEL_ENABLED: "address 12 Elm St", "lives at 12 Elm St", only when it reads as a street. */
  if (exitAddressBareLabelEnabled()) {
    for (const match of turn.matchAll(BARE_ADDRESS_LABEL)) {
      const rest = turn.slice((match.index ?? 0) + match[0].length);
      const found = ADDRESS_THROUGH_ZIP.exec(rest) ?? ADDRESS_TO_END.exec(rest);
      if (found && STREET_SHAPE.test(found[0].replace(/^\S+/, ""))) return found[0].replace(/[\s,]+$/g, "").replace(/\s+/g, " ");
    }
  }
  return null;
}

/** The Permanent Address the manager typed, the later turn winning, or null. */
export function readPermanentAddress(rawText: string): string | null {
  if (!exitIntakeFixEnabled()) return null;
  let address: string | null = null;
  for (const turn of (rawText ?? "").split(JOIN)) address = addressIn(turn) ?? address;
  return address;
}

/*
 * ============================================================================
 * ONLY THE MANAGER'S OWN ADDRESS (Pau via QA, item 19, 17 and 20 Nov 2026)
 * ============================================================================
 *
 * An exit form came back with a home address the manager never typed. The staff record carries no address, so it can
 * only come from text someone else wrote (the agent loop's card account, which Create drafts from). An address is the
 * manager's when its letters and digits appear, in order, in a message they typed in this chat. Never gated by a flag:
 * it only ever leaves something out.
 */
const addressKey = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Whether `address` is in `managerText` (every message the manager typed in this chat), letters and digits alike. */
export function addressTypedIn(address: string, managerText: string): boolean {
  const want = addressKey(address);
  return want !== "" && addressKey(managerText).includes(want);
}

/**
 * `text` (an account someone other than the manager wrote) without any labelled address ("home address 412 …") the
 * manager did not type in `managerText`; the label goes with it. `removed` lists what was left out.
 */
export function withoutUntypedAddresses(text: string, managerText: string): { text: string; removed: string[] } {
  const spans: [number, number, string][] = [];
  for (const match of text.matchAll(ADDRESS_LABEL)) {
    const start = match.index ?? 0;
    const rest = text.slice(start + match[0].length);
    const found = ADDRESS_THROUGH_ZIP.exec(rest) ?? ADDRESS_TO_END.exec(rest);
    if (!found) continue;
    const address = found[0].replace(/[\s,]+$/g, "");
    if (!addressTypedIn(address, managerText)) spans.push([start, start + match[0].length + found[0].length, address.replace(/\s+/g, " ")]);
  }
  if (spans.length === 0) return { text, removed: [] };
  let kept = "";
  let at = 0;
  for (const [start, end] of spans) {
    kept += text.slice(at, start);
    at = end;
  }
  kept += text.slice(at);
  const tidy = kept
    .replace(/\b(?:her|his|their|the|and|with)\s*([.,;])/gi, "$1")
    .replace(/\s+([.,;!?])/g, "$1")
    .replace(/([.,;])\s*[.,;]+/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/^[\s.,;]+/, "")
    .trim();
  return { text: tidy, removed: spans.map(([, , address]) => address) };
}

/**
 * Whether `candidate` sits inside the Permanent Address the manager typed in
 * `text` ("Main St" in "permanent address 123 Main St, …"): a street, not a
 * person. Only with EXIT_INTAKE_FIX_ENABLED.
 */
export function inStatedPermanentAddress(candidate: string | null | undefined, text: string): boolean {
  const phrase = candidate?.trim().toLowerCase();
  if (!phrase || !exitIntakeFixEnabled()) return false;
  const address = readPermanentAddress(normalize(text));
  return address !== null && address.toLowerCase().includes(phrase);
}

/** EXIT_STATED_ONLY_ENABLED: the manager's words say the employee was let go ("your employment … is terminated"). */
const TERMINATED = /\b(?:terminated|termination|terminating|fired|let (?:him|her|them)? ?go|dismissed|dismissal)\b/i;

/*
 * EXIT_TERMINATION_STATED_ENABLED (QA's Sunny round-5 live tester, 8 Nov 2026, item 4): the reason a termination
 * letter states — "This decision follows the text message you sent …", "terminated due to …", "the reason for the
 * termination is …" — in the manager's words, ended where the reason's sentence ends.
 */
const TERMINATION_REASON = [
  /\bthis decision (?:follows|is based on|is due to|comes after)\s+/i,
  /\b(?:terminated|termination|let go|dismissed)\b[^.;!?\n]{0,40}?\b(?:because of|because|due to|following|for)\s+(?=\S)/i,
  /\breason for (?:the |your |(?:her|his|their) )?(?:termination|separation|dismissal)\s*(?:is|was|:|-|–|—)\s*/i,
];

function terminationReason(text: string): string | null {
  for (const pattern of TERMINATION_REASON) {
    const match = pattern.exec(text);
    if (!match) continue;
    const from = (match.index ?? 0) + match[0].length;
    const close = /[.!?\n]/.exec(text.slice(from));
    if (close && text[from + close.index] === "?") continue;
    const raw = text.slice(from, close ? from + close.index : text.length).replace(/[,\s]+$/g, "").trim();
    if (raw.split(/\s+/).length < 3) continue;
    return sentence(aboutTheEmployee(raw));
  }
  return null;
}

/**
 * FIELD_LABEL_NOT_A_QUESTION_ENABLED (QA, 8 Nov 2026, from the sibling app's live tester; the same here): "how employee resigned - told
 * management" fills the How Employee Resigned line by its own label. A known channel in it ("by text") is read as
 * before; otherwise the manager's words after the label are the line, ended where the sentence ends.
 */
const METHOD_LABEL = /\bhow\s+(?:the\s+)?employee\s+resigned\s*(?:[-–—:=]|\bis\b|\bwas\b)\s*/i;

function labelledMethod(turn: string): string | null {
  if (!fieldLabelNotAQuestionEnabled()) return null;
  const match = METHOD_LABEL.exec(turn);
  if (!match) return null;
  const from = (match.index ?? 0) + match[0].length;
  const end = /[.;!?\n]/.exec(turn.slice(from));
  const raw = turn.slice(from, end ? from + end.index : turn.length).trim();
  if (raw.split(/\s+/).length < 2) return null;
  return sentence(raw);
}

/*
 * The letter speaks to the employee ("the text message you sent to your Salon Director … you would turn in your
 * keys"); the form speaks about them (QA's round-6 follow-up, 8 Nov 2026): the first "you"/"your" is "the employee"
 * ("the employee's"), every later one "they"/"them"/"their", and "yourself" is "themselves".
 */
const OBJECT_BEFORE = /\b(?:to|for|with|about|of|at|by|from|told|asked|gave|give|sent|informed|warned|reminded|thank|thanked|let|see|saw|called|contacted|met)\s+$/i;
const AGREES: Record<string, string> = { were: "was", are: "is", have: "has", do: "does", "'re": " is", "'ve": " has", "’re": " is", "’ve": " has" };

function aboutTheEmployee(reason: string): string {
  let named = false;
  return reason.replace(
    /\b(yourself|yours|your|you)\b(['’](?:re|ve|d|ll))?(\s+(?:were|are|have|do)\b)?/gi,
    (match: string, word: string, contraction: string | undefined, verb: string | undefined, index: number) => {
      const lower = word.toLowerCase();
      const first = !named;
      named = true;
      const capital = index === 0 || /[.!?]\s*$/.test(reason.slice(0, index));
      const cap = (out: string) => (capital ? out.charAt(0).toUpperCase() + out.slice(1) : out);
      if (lower === "yourself") return cap("themselves");
      if (lower === "yours") return cap(first ? "the employee's" : "theirs");
      if (lower === "your") return cap(first ? "the employee's" : "their");
      const object = !contraction && !verb && OBJECT_BEFORE.test(reason.slice(0, index));
      if (object) return cap(first ? "the employee" : "them");
      if (!first) return cap(`they${contraction ?? ""}${verb ?? ""}`);
      const agreed = contraction ? (AGREES[contraction.toLowerCase()] ?? contraction) : "";
      const verbAgreed = verb ? verb.replace(/\S+$/, (v) => AGREES[v.toLowerCase()] ?? v) : "";
      return cap(`the employee${agreed}${verbAgreed}`);
    },
  );
}

/*
 * EXIT_TYPO_WORDS_ENABLED (Pau's P17, Sunny production, 10 Nov 2026): "salon items will be returneded … they are
 * eligiable for rehire" left Store Items Returned and Eligible for Rehire blank — the readers match "returned" and
 * "eligible", and the typed words were one or two letters off. With the flag on, the words the answer readers key on
 * are read through a close-spelling check first: a word the reader does not know, with the same first letter and one
 * letter off (two from seven letters), is read as that word. Only for reading the answers; what the manager wrote is
 * quoted as written.
 */
const EXIT_WORDS = ["returned", "returning", "return", "returns", "eligible", "ineligible", "eligibility", "rehire", "rehired", "rehirable", "deducted", "deduction", "forfeited", "forfeit", "minimum"];
const KNOWN = new Set(EXIT_WORDS);
/**
 * Real words one or two letters from a target: never "corrected" ("she retired" is not "she rehired").
 * QA, R713 (11 Nov 2026): "he is not required back" read as "not rehired" — every word on an English word list that
 * the check would change is here, except plain forms of the readers' own words ("deducts", "rehires", "forfeits").
 */
const REAL_WORDS = new Set([
  "retired", "retire", "retires", "retiring", "reliable", "related", "retained", "retain", "retains", "retuned",
  "minimal", "deduced", "deduce", "regained", "relined", "remained", "refunded", "reported", "rehired", "elegant",
  "debuted", "decocted", "decoction", "dedicated", "dedication", "deduces", "deductive", "defect", "defected",
  "defecting", "defection", "defects", "defunction", "degusted", "dejected", "dejection", "depicted", "depiction",
  "deputed", "detect", "detected", "detecting", "detection", "detects", "elidible", "eligibly", "eludible",
  "exigible", "forefeet", "forefelt", "forest", "forested", "foresting", "forests", "forfair", "forfaired",
  "forfaiter", "forfend", "forfended", "forhent", "forlent", "fornent", "forwent", "ineligibly", "ineludible",
  "intelligible", "maximum", "minibus", "minicam", "minicom", "minimax", "minimism", "minimus", "minium", "miniums",
  "rebored", "reburied", "reburying", "recitable", "recited", "recured", "recures", "recuring", "recurred",
  "recurring", "recursed", "recursing", "recurved", "recurving", "redshire", "reearned", "reearning", "reearns",
  "referable", "refiled", "refinable", "refined", "refire", "refired", "refires", "refixed", "rehinge", "rehinged",
  "rehomed", "rejourn", "rejourned", "rejourning", "rejourns", "relivable", "relived", "remised", "remixed",
  "reoiled", "repair", "repairable", "repaired", "repairing", "repairs", "reparable", "repined", "repugned",
  "repugning", "repugns", "repured", "repures", "repuring", "requins", "requirable", "require", "required",
  "requires", "requiring", "rerunning", "reshine", "reshined", "resided", "resiled", "resined", "resited", "resized",
  "respirable", "respire", "respired", "resurged", "resurging", "retaining", "retarded", "retarding", "retards",
  "retiled", "retimed", "retiree", "retirer", "retorn", "retorted", "retorting", "retorts", "retoured", "retouring",
  "retours", "retried", "retrying", "retunded", "retunding", "retunds", "retunes", "retuning", "returf", "returfed",
  "returfing", "returfs", "returnee", "returnees", "returner", "returners", "returnik", "returniks", "reurged",
  "reurging", "reverable", "revered", "reviled", "revisable", "revised", "revivable", "revive", "revived", "revives",
  "reviving", "rewirable", "rewire", "rewired", "rewires", "rewiring",
]);

export function withExitWordsSpelled(turn: string): string {
  return turn.replace(/[A-Za-z]{5,}/g, (word) => {
    const lower = word.toLowerCase();
    if (KNOWN.has(lower) || REAL_WORDS.has(lower)) return word;
    const limit = lower.length >= 7 ? 2 : 1;
    const close = EXIT_WORDS.filter((target) => target[0] === lower[0] && Math.abs(target.length - lower.length) <= limit && editDistance(lower, target) <= limit);
    if (close.length === 0) return word;
    const best = close.reduce((a, b) => (editDistance(lower, a) <= editDistance(lower, b) ? a : b));
    return best;
  });
}

/* ------------------------------------------------------------ reading -- */

function readAnswers(turn: string): Partial<Record<ExitAnswerKey, Reading>> {
  const out: Partial<Record<ExitAnswerKey, Reading>> = {};
  const put = (key: ExitAnswerKey, reading: Reading) => {
    if (reading === undefined) return;
    const current = out[key];
    out[key] = current === undefined ? reading : current === reading ? current : "conflict";
  };

  for (const sentence of statements(turn)) {
    let previous: Returns = { items: undefined, key: undefined };
    for (const clause of clauses(sentence)) {
      const found = returnsIn(clause);
      let { items, key } = found;
      if (items === undefined && elliptical(clause, ITEM)) items = flip(previous.key ?? previous.items);
      if (key === undefined && elliptical(clause, KEY)) key = flip(previous.items ?? previous.key);
      if (items === undefined && sharedVerb(clause, ITEM)) items = previous.key ?? previous.items;
      if (key === undefined && sharedVerb(clause, KEY)) key = previous.items ?? previous.key;

      put("store_items_returned", items);
      put("salon_key_returned", key);
      put("payroll_deduction_applicable", payrollDeduction(clause, sentence));
      put("dropped_to_minimum_wage", minimumWage(clause));
      put("forfeit_bonus", bonusForfeited(clause));
      put("eligible_for_rehire", rehireEligible(clause));
      previous = { items, key };
    }
  }
  return out;
}

/**
 * Everything the manager's words establish for the Details lines.
 *
 * `today` is the business day, for the dates `exit-facts.ts` reads.
 */
export function readExitDetails(rawText: string, today: string, facts?: ExitFacts): ExitDetails {
  const text = normalize(rawText);
  const turns = text.split(JOIN).map((turn) => turn.trim()).filter(Boolean);
  const exitFacts = facts ?? readExitFacts(text, today);

  const answers: Partial<Record<ExitAnswerKey, YesNo>> = {};
  const ambiguities: ExitDetailAmbiguity[] = [];
  let method: string | null = null;
  let reason: string | null = null;

  const settled: Partial<Record<ExitAnswerKey, Reading>> = {};
  for (const turn of turns) {
    // THE LATER TURN WINS: a turn that answers a question replaces the answer.
    for (const [key, reading] of Object.entries(readAnswers(exitTypoWordsEnabled() ? withExitWordsSpelled(turn) : turn)) as [ExitAnswerKey, Reading][]) {
      if (reading !== undefined) settled[key] = reading;
    }
    // FIELD_LABEL_NOT_A_QUESTION_ENABLED: "how employee resigned - told management" is the manager's own answer for that line.
    method = joinMethods(methodsIn(turn)) ?? labelledMethod(turn) ?? method;
    reason = reasonIn(turn) ?? reason;
  }
  for (const key of EXIT_ANSWER_KEYS) {
    const reading = settled[key];
    if (reading === "conflict") ambiguities.push({ kind: "answer_conflict", key });
    else if (reading) answers[key] = reading;
  }

  // EXIT_STATED_ONLY_ENABLED: a termination is not a resignation — how and why they "resigned" are never read from it.
  if (exitStatedOnlyEnabled() && TERMINATED.test(text)) {
    method = null;
    // EXIT_TERMINATION_STATED_ENABLED: the reason the manager stated for the termination ("This decision follows …").
    reason = exitTerminationStatedEnabled() ? terminationReason(text) : null;
  }
  const permanentAddress = readPermanentAddress(text);
  return {
    resignationDate: exitFacts.resignationDate,
    resignationMethod: method,
    resignationReason: reason,
    ...(permanentAddress ? { permanentAddress } : {}),
    answers,
    ambiguities,
  };
}

/*
 * ============================================================================
 * HOW THE PERSON RESIGNED IS HOW THEY QUIT (QA's Bubbles round 2, 22 Nov 2026, U26)
 * ============================================================================
 *
 * "<GM> called and left a voicemail for <P> when she did not show for her shift. Later that day <P> returned the call
 * and told <AGM> … she quit effective immediately." saved How Employee Resigned "Voicemail": the voicemail was the
 * manager's, not how she quit. Two readings for the agent loop's exit card, from the line's own methods and the exit
 * form's own reader, no new word lists:
 *
 *   `EXIT_METHOD_LABELS`            the methods this line takes; the model reads one (`exit_method`).
 *   `quoteNamesMethod`              the manager's quoted words name that method: half its words or more (three letters
 *                                   or more each), said whole, as a prefix, or a close spelling; or the line's own
 *                                   reader reads it in the quote.
 *   `resignationStatementMethod`    with no method from the model: only the sentences the exit form's own reader reads a
 *                                   resignation type from (`readExitFacts`, one sentence at a time) are read for the
 *                                   method; undefined when no sentence states one (the whole account is read, as before).
 */
export const EXIT_METHOD_LABELS: readonly string[] = METHODS.map((method) => method.label);

export function quoteNamesMethod(quote: string, label: string): boolean {
  if (!EXIT_METHOD_LABELS.includes(label)) return false;
  if (methodsIn(normalize(quote)).includes(label)) return true;
  const wordsOf = (text: string) => [...new Set((text.toLowerCase().match(/[a-z]+/g) ?? []).filter((word) => word.length >= 3))];
  const labelWords = wordsOf(label);
  const quoted = wordsOf(quote);
  const named = labelWords.filter((word) =>
    quoted.some((typed) => typed === word || word.startsWith(typed) || typed.startsWith(word) || (typed.length >= 5 && word.length >= 5 && editDistance(typed, word) <= 2)),
  );
  return labelWords.length > 0 && named.length >= Math.ceil(labelWords.length / 2);
}

export function resignationStatementMethod(rawText: string, today: string): string | null | undefined {
  const stating: string[] = [];
  for (const turn of normalize(rawText).split(JOIN)) {
    for (const sentence of statements(turn)) {
      if ((exitFactValues(readExitFacts(sentence, today)).checked[EXIT_TYPE_GROUP] ?? []).length > 0) stating.push(sentence);
    }
  }
  if (stating.length === 0) return undefined;
  const found: string[] = [];
  for (const sentence of stating) for (const label of methodsIn(sentence)) if (!found.includes(label)) found.push(label);
  return joinMethods(found);
}

/** The Details answers as form values, keyed the way the stored version keys them. */
export function exitDetailValues(details: ExitDetails): {
  values: Record<string, string>;
  checked: Record<string, string[]>;
} {
  const values: Record<string, string> = {};
  if (details.permanentAddress) values[EXIT_PERMANENT_ADDRESS_KEY] = details.permanentAddress;
  if (details.resignationDate) values[EXIT_DETAIL_FIELDS.resignationDate] = details.resignationDate;
  if (details.resignationMethod) values[EXIT_DETAIL_FIELDS.resignationMethod] = details.resignationMethod;
  if (details.resignationReason) values[EXIT_DETAIL_FIELDS.resignationReason] = details.resignationReason;
  const checked: Record<string, string[]> = {};
  for (const [key, answer] of Object.entries(details.answers)) {
    if (answer) checked[key] = [answer];
  }
  return { values, checked };
}

/** Whether the manager's words answered anything on the Details lines. */
export function exitDetailsSupplied(details: ExitDetails): boolean {
  return (
    details.resignationMethod !== null ||
    details.resignationReason !== null ||
    Boolean(details.permanentAddress) ||
    Object.keys(details.answers).length > 0 ||
    details.ambiguities.length > 0
  );
}

/* ---------------------------------------------------------- corrections -- */

const INFORMATION_REQUEST =
  /^\s*(?:please\s+)?(?:tell me|explain|show me|remind me|walk me through|help me|find|look up|search|i need to know|i want to know|wondering)\b/i;

/**
 * Every exit-form key a chat correction may reach: HR's Details lines, the
 * form's own dates and Resignation Details boxes, and the employee's name.
 */
export const EXIT_CORRECTABLE_KEYS: ReadonlySet<string> = new Set([
  ...EXIT_STATED_KEYS,
  ...EXIT_DERIVED_KEYS,
  "employee_name",
]);

/**
 * ============================================================================
 * "ACTUALLY SHE DID BRING THE KEY BACK" — A CORRECTION TO THE OPEN EXIT FORM
 * ============================================================================
 *
 * Read with the same two readers the draft was filled from, over the ONE turn
 * being answered, and returned as the manager's own edit (it replaces what is
 * there, because replacing is what they asked for). A question is never a
 * correction, and a turn neither reader finds anything in returns null so the
 * conversation carries on as usual.
 *
 * A REQUEST FOR INFORMATION IS NOT A CORRECTION EITHER. "Tell me the rehire
 * policy for no call no shows" has no question mark and would otherwise tick
 * No Call No Show on somebody's record. A turn that opens like a question or
 * a request, or talks about policy, is left to the ordinary conversation —
 * the manager can still change the form by hand.
 *
 * HOW THEY LEFT REPLACES BOTH BOXES. "Actually she was a no call no show"
 * ticks No Call No Show and clears Submitted & Fulfilled Notice, rather than
 * leaving the form saying both.
 */
export function exitCorrectionValues(
  text: string,
  today: string,
): { values: Record<string, string>; checked: Record<string, string[]> } | null {
  if (isQuestion(text) || INFORMATION_REQUEST.test(text) || /\bpolic(?:y|ies)\b/i.test(text)) return null;
  const facts = readExitFacts(text, today);
  const { values, checked } = exitDetailValues(readExitDetails(text, today, facts));
  const derived = exitFactValues(facts);
  Object.assign(values, derived.values);
  if (facts.noticeOptions.length + facts.typeOptions.length > 0) {
    checked[EXIT_NOTICE_GROUP] = facts.noticeOptions;
    checked[EXIT_TYPE_GROUP] = facts.typeOptions;
  }
  return Object.keys(values).length + Object.keys(checked).length > 0 ? { values, checked } : null;
}
