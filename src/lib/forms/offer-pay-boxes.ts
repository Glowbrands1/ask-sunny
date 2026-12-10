import { envFlag } from "@/lib/config/chat-quality-flags";

import type { FormBlock, FormDocument, FormField } from "./document";

/**
 * ============================================================================
 * AN OFFER LETTER'S PAY IS TWO AMOUNT BOXES (HR, 9 Dec 2026; OFFER_PAY_BOXES_ENABLED, default off)
 * ============================================================================
 *
 * HR, in the 9 Dec meeting: "if someone tells Bubbles in the offer letter that it's for a general manager and the pay is
 * $45,000, Do they have to be specific to say it's $45,000 per year? Because if they just— because obviously we're not
 * paying $45 an hour. So that's, that's where I think, I don't know if we give them boxes where they enter the hourly
 * pay or an annual salary so that it always transfers over to the letter correctly." Earlier: "if you just put in
 * $16,000, then on the offer letter it just says $16,000. There's no dollar sign in front of it. And it doesn't say per
 * hour".
 *
 * ON. The letter's one typed pay sentence ("Pay type and amount", key `pay_line`) is replaced, when the document is
 * read, by two boxes that take the amount only: "Hourly pay ($ per hour)" and "Annual salary ($ per year)". The letter
 * prints the one that is filled as "$16.00 per hour" (cents) or "$45,000 per year" (thousands with commas, no cents).
 *   - Exactly one box is filled before the letter is sent for approval or finalized (`offerPaySubmissionIssue`).
 *   - A box holds a number. Anything else is refused at the save with a message, never printed
 *     (`offerPayBoxRefusal`), and so is an hourly amount of 1,000 or more, or a yearly one under 1,000: those are the
 *     wrong box.
 *   - The chat writes the box the manager's words name ("per hour", "hourly", "per year", "a year", "salary",
 *     "annual"); when they name neither, it asks "Is $45,000 per hour or per year?" and writes nothing
 *     (`offerPayFromWords`, `routeOfferPay`). It never decides by the size of the amount.
 *
 * FORMS ALREADY SAVED. A letter started before the boxes keeps its `pay_line` value. With both boxes empty, the letter
 * prints that line exactly as before, and it may be sent without a box. The read-time change is the convention of
 * `payroll-amount-field.ts`: no new published revision, so a letter filed on any version reads the same way.
 *
 * OFF. Nothing changes: the document is read as stored, and `{{pay_line}}` prints the stored line, as before.
 */
export const OFFER_PAY_BOXES_FLAG = "OFFER_PAY_BOXES_ENABLED";

export function offerPayBoxesEnabled(): boolean {
  return envFlag(OFFER_PAY_BOXES_FLAG);
}

/** The letter's one typed pay sentence, before the boxes. Its placeholder is what the letter prints. */
export const OFFER_PAY_LINE_KEY = "pay_line";
export const OFFER_PAY_HOURLY_KEY = "pay_hourly";
export const OFFER_PAY_ANNUAL_KEY = "pay_annual";
export const OFFER_PAY_HOURLY_LABEL = "Hourly pay ($ per hour)";
export const OFFER_PAY_ANNUAL_LABEL = "Annual salary ($ per year)";

/** How the chat asks for the pay when the manager gave none: either box, the amount and which one. */
export const OFFER_PAY_STILL_NEEDED_LABEL = "Pay: the hourly amount (per hour) or the annual salary (per year)";

export const OFFER_PAY_BOX_KEYS: ReadonlySet<string> = new Set([OFFER_PAY_HOURLY_KEY, OFFER_PAY_ANNUAL_KEY]);

export type OfferPayUnit = "hourly" | "annual";

const BOX_OF: Record<OfferPayUnit, string> = { hourly: OFFER_PAY_HOURLY_KEY, annual: OFFER_PAY_ANNUAL_KEY };
const LABEL_OF: Record<string, string> = { [OFFER_PAY_HOURLY_KEY]: OFFER_PAY_HOURLY_LABEL, [OFFER_PAY_ANNUAL_KEY]: OFFER_PAY_ANNUAL_LABEL };

/** Hourly pay is under this; a yearly salary is at least this. The same line the sibling's pay reader draws. */
const HOURLY_CEILING = 1000;

/* ---------------------------------------------------------------- messages --- */

export const OFFER_PAY_NEITHER_MESSAGE = `Enter the pay before this letter is sent: the amount in "${OFFER_PAY_HOURLY_LABEL}" or in "${OFFER_PAY_ANNUAL_LABEL}".`;

export const OFFER_PAY_BOTH_MESSAGE = `Fill in only one pay box, "${OFFER_PAY_HOURLY_LABEL}" or "${OFFER_PAY_ANNUAL_LABEL}". Clear the one that does not apply.`;

/** The question the chat asks when the manager's words give an amount and no unit. The sibling's wording, exactly. */
export function offerPayQuestionFor(amount: string): string {
  const typed = amount.trim();
  return `Is ${typed.startsWith("$") ? typed : `$${typed}`} per hour or per year?`;
}

/* ----------------------------------------------------------------- amounts --- */

const AMOUNT = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?$/;

/** A box's amount as a number: digits, an optional "$", comma thousands and up to two decimals. Anything else is null. */
export function offerPayAmount(raw: string | null | undefined): number | null {
  const match = AMOUNT.exec((raw ?? "").trim());
  if (!match) return null;
  const amount = Number(`${match[1]!.replace(/,/g, "")}${match[2] ?? ""}`);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

/** "$16.00 per hour". */
export function hourlyPayLine(amount: number): string {
  return `$${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} per hour`;
}

/** "$45,000 per year". */
export function annualPayLine(amount: number): string {
  return `$${Math.round(amount).toLocaleString("en-US")} per year`;
}

/**
 * Why a box's value cannot be saved, or null. A blank is a cleared box (fine). The manager typed into a box, so the
 * message names the box and what to type there.
 */
export function offerPayBoxRefusal(key: string, raw: string | null | undefined): string | null {
  if (!OFFER_PAY_BOX_KEYS.has(key)) return null;
  const typed = (raw ?? "").trim();
  if (typed === "") return null;
  const amount = offerPayAmount(typed);
  if (amount === null) {
    return `"${typed}" is not an amount. Type only the number in "${LABEL_OF[key]}", for example ${key === OFFER_PAY_HOURLY_KEY ? "16.50" : "45000"}. The letter adds the $ and "${key === OFFER_PAY_HOURLY_KEY ? "per hour" : "per year"}".`;
  }
  if (key === OFFER_PAY_HOURLY_KEY && amount >= HOURLY_CEILING) {
    return `${annualPayLine(amount).replace(/ per year$/, "")} is not an hourly rate. If it is a yearly salary, type it in "${OFFER_PAY_ANNUAL_LABEL}".`;
  }
  if (key === OFFER_PAY_ANNUAL_KEY && amount < HOURLY_CEILING) {
    return `${hourlyPayLine(amount).replace(/ per hour$/, "")} is not a yearly salary. If it is hourly pay, type it in "${OFFER_PAY_HOURLY_LABEL}".`;
  }
  return null;
}

/* ---------------------------------------------------------------- printing --- */

type Values = Readonly<Record<string, string | null | undefined>>;

const text = (values: Values, key: string) => (typeof values[key] === "string" ? values[key]!.trim() : "");

/**
 * What `{{pay_line}}` prints. One box filled with an amount: "$16.00 per hour" or "$45,000 per year". Both boxes empty:
 * the stored pay line exactly as before (a letter saved before the boxes), or the blank line. Both filled, or an amount
 * that cannot be read: the blank line, never a guess (the letter cannot be sent like that).
 */
export function offerPayPrinted(values: Values): string {
  const hourly = text(values, OFFER_PAY_HOURLY_KEY);
  const annual = text(values, OFFER_PAY_ANNUAL_KEY);
  if (hourly === "" && annual === "") return text(values, OFFER_PAY_LINE_KEY) || "________";
  if (hourly !== "" && annual !== "") return "________";
  const amount = offerPayAmount(hourly || annual);
  if (amount === null) return "________";
  return hourly ? hourlyPayLine(amount) : annualPayLine(amount);
}

/* ------------------------------------------------------- the boxes on a form --- */

function box(key: string, label: string, help: string): FormBlock {
  const field: FormField = { key, label, input: "text", responsibility: "manager", help };
  return { kind: "field", audience: "screen", field };
}

function isOfferPayLetter(document: FormDocument): boolean {
  const hasPayField = document.blocks.some((block) => block.kind === "field" && block.field.key === OFFER_PAY_LINE_KEY);
  const printsPay = document.blocks.some((block) => block.kind === "paragraph" && block.text.includes(`{{${OFFER_PAY_LINE_KEY}}}`));
  return hasPayField && printsPay;
}

/** Whether this document carries the two pay boxes (the flag was on when it was read, or a version that has them). */
export function hasOfferPayBoxes(document: FormDocument): boolean {
  return document.blocks.some((block) => block.kind === "field" && block.field.key === OFFER_PAY_HOURLY_KEY);
}

/**
 * On: an offer letter's "Pay type and amount" line becomes the two boxes, where it stood. Off, or any other document, or
 * one that already has them: returned as it is.
 */
export function withOfferPayBoxes(document: FormDocument): FormDocument {
  if (!offerPayBoxesEnabled() || hasOfferPayBoxes(document) || !isOfferPayLetter(document)) return document;
  const blocks = document.blocks.flatMap((block): FormBlock[] =>
    block.kind === "field" && block.field.key === OFFER_PAY_LINE_KEY
      ? [
          box(OFFER_PAY_HOURLY_KEY, OFFER_PAY_HOURLY_LABEL, 'The amount only, for example 16.50. The letter prints "$16.50 per hour". Leave it empty for a salary.'),
          box(OFFER_PAY_ANNUAL_KEY, OFFER_PAY_ANNUAL_LABEL, 'The amount only, for example 45000. The letter prints "$45,000 per year". Leave it empty for hourly pay.'),
        ]
      : [block],
  );
  return { ...document, blocks };
}

/* ---------------------------------------------------- before it is sent --- */

/**
 * The pay, checked when the letter is sent for approval or finalized: one box, holding an amount. A letter saved before
 * the boxes, with its pay line filled and both boxes empty, passes as it always did. Null on any other form.
 */
export function offerPaySubmissionIssue(
  document: FormDocument,
  values: readonly { fieldKey: string; value: string | null }[],
): { fields: { key: string; label: string }[]; message: string } | null {
  if (!hasOfferPayBoxes(document)) return null;
  const stored = Object.fromEntries(values.map((row) => [row.fieldKey, row.value ?? ""]));
  const hourly = text(stored, OFFER_PAY_HOURLY_KEY);
  const annual = text(stored, OFFER_PAY_ANNUAL_KEY);
  const both = [
    { key: OFFER_PAY_HOURLY_KEY, label: OFFER_PAY_HOURLY_LABEL },
    { key: OFFER_PAY_ANNUAL_KEY, label: OFFER_PAY_ANNUAL_LABEL },
  ];
  if (hourly !== "" && annual !== "") return { fields: both, message: OFFER_PAY_BOTH_MESSAGE };
  if (hourly === "" && annual === "") {
    return text(stored, OFFER_PAY_LINE_KEY) !== "" ? null : { fields: both, message: OFFER_PAY_NEITHER_MESSAGE };
  }
  const key = hourly ? OFFER_PAY_HOURLY_KEY : OFFER_PAY_ANNUAL_KEY;
  const refusal = offerPayBoxRefusal(key, hourly || annual);
  return refusal ? { fields: both.filter((entry) => entry.key === key), message: refusal } : null;
}

/* ------------------------------------------------------ the manager's words --- */

const HOURLY_WORDS = /\b(?:per|an?|each|every)\s+(?:hour|hr)\b|\/\s*(?:hour|hr|h)\b|\bhourly\b|\d\s*(?:hr|hrs)\b/i;
const ANNUAL_WORDS = /\b(?:per|a|each|every)\s+(?:year|yr)\b|\/\s*(?:year|yr)\b|\b(?:yearly|annual|annually|salary|salaried|per\s+annum)\b|\d\s*(?:yr)\b/i;
/** A whole answer that is only the unit ("per year", "hourly", "it's a salary"): the answer to the app's question. */
const BARE_ANSWER = /^\s*(?:it'?s\s+|it\s+is\s+|that'?s\s+)?(?:per\s+|an?\s+|by\s+the\s+)?(hour|hr|hourly|year|yr|yearly|annual|annually|salary|salaried)\b[\s.!]*$/i;

function unitsIn(words: string): OfferPayUnit[] {
  const units: OfferPayUnit[] = [];
  if (HOURLY_WORDS.test(words)) units.push("hourly");
  if (ANNUAL_WORDS.test(words)) units.push("annual");
  return units;
}

/** On: a message that is only the unit ("per year", "hourly") answers the pay question and names nobody. */
export function isOfferPayUnitAnswer(words: string): boolean {
  return offerPayBoxesEnabled() && bareAnswer(words) !== null;
}

function bareAnswer(words: string): OfferPayUnit | null {
  const match = BARE_ANSWER.exec(words);
  if (!match) return null;
  return /^h/i.test(match[1]!) ? "hourly" : "annual";
}

/** A money amount in words: "$45,000", "45,000", "45k", "$16", "16.50", "16/hr", "16 an hour". */
const MONEY = /(\$\s*)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?(\s*k\b)?/gi;

interface Found {
  readonly typed: string;
  readonly amount: number;
  readonly index: number;
  readonly end: number;
  readonly dollar: boolean;
}

function amountsIn(words: string): Found[] {
  const found: Found[] = [];
  for (const match of words.matchAll(MONEY)) {
    const index = match.index ?? 0;
    const before = words.slice(Math.max(0, index - 1), index);
    // Part of a date or a time (12/15/2026, 9:30, 2026-12-15) or of a word (R2): not money.
    if (!match[1] && /[\w/:\-.]/.test(before)) continue;
    if (/^[/:\-]\s*\d/.test(words.slice(index + match[0].length))) continue;
    const base = Number(`${match[2]!.replace(/,/g, "")}${match[3] ?? ""}`) * (match[4] ? 1000 : 1);
    if (!Number.isFinite(base) || base <= 0) continue;
    found.push({ typed: match[0].trim(), amount: base, index, end: index + match[0].length, dollar: Boolean(match[1]) });
  }
  return found;
}

/** The unit written right beside one amount ("$16 an hour", "45,000/yr", "a salary of $45,000"), or null. */
function unitBeside(words: string, found: Found): OfferPayUnit | null {
  // Within the amount's own message (one per line).
  const after = unitsIn(words.slice(found.end, found.end + 18).split("\n")[0]!);
  if (after.length === 1) return after[0]!;
  const before = unitsIn(words.slice(Math.max(0, found.index - 24), found.index).split("\n").at(-1)!);
  if (before.length === 1) return before[0]!;
  return null;
}

/** Words about pay right before an amount: "pay", "rate", "wage", "salary", "make", "offer", "at". */
const PAY_CUE = /\b(?:pay|paid|paying|rate|wage|wages|salary|compensation|comp|make|making|earn|earning|offer(?:ing)?|starting|start(?:s)? at)\b[^.\n\d$]{0,16}$/i;

/**
 * The pay the manager's words give, and the unit their words give it:
 *   `stated`  an amount, and per hour or per year said beside it, or said once in these words (not both);
 *   `unclear` an amount and no unit (or both units with neither beside it): ask `ask`, write nothing;
 *   null      no pay in these words.
 * The unit counts only in the message that gives the amount, or as the whole next answer: a unit said about another
 * amount in another message decides nothing. `words` are the messages one per line.
 * An amount is money only with a "$", a unit beside it, "k", or a pay word right before it ("the pay is 45000"):
 * hours, dates and counts are not pay. `answer` is the manager's latest message, which may be only the unit ("per year")
 * answering the app's question about an amount in an earlier message.
 */
export function offerPayFromWords(
  words: string,
  answer = "",
): { kind: "stated"; unit: OfferPayUnit; key: string; amount: string } | { kind: "unclear"; amount: string; ask: string } | null {
  const amounts = amountsIn(words).filter(
    (found) => found.dollar || /k$/i.test(found.typed) || unitBeside(words, found) !== null || PAY_CUE.test(words.slice(Math.max(0, found.index - 40), found.index).split("\n").at(-1)!),
  );
  const pay = amounts.at(-1);
  if (!pay) return null;
  const amount = pay.typed.replace(/^\$\s*/, "");
  // The unit in the message that gives the amount, never one said about another amount in another message.
  const lineStart = words.lastIndexOf("\n", pay.index) + 1;
  const lineEnd = words.indexOf("\n", pay.end);
  const own = unitsIn(words.slice(lineStart, lineEnd < 0 ? undefined : lineEnd));
  const unit = unitBeside(words, pay) ?? (own.length === 1 ? own[0]! : null) ?? bareAnswer(answer);
  if (!unit) return { kind: "unclear", amount, ask: offerPayQuestionFor(amount) };
  const number = /k$/i.test(amount) ? String(pay.amount) : amount;
  return { kind: "stated", unit, key: BOX_OF[unit], amount: number };
}

/**
 * The chat's pay write on a letter with the boxes. `values` is what the model asked to write (either box, or the old
 * `pay_line`); `words` are the manager's messages of this request. The amount must be in their words (never the
 * model's own figure), and so must the unit: then the amount goes into the box their words name and the other box is
 * cleared. Otherwise nothing about the pay is written: `ask` is the app's question when they gave an amount and no
 * unit, and `refused` says why.
 */
export function routeOfferPay(
  values: Readonly<Record<string, string>>,
  words: string,
  answer = "",
): { values: Record<string, string>; ask: string | null; refused: { key: string; reason: string }[] } {
  const keys = [OFFER_PAY_HOURLY_KEY, OFFER_PAY_ANNUAL_KEY, OFFER_PAY_LINE_KEY].filter((key) => key in values);
  if (keys.length === 0) return { values: { ...values }, ask: null, refused: [] };
  const rest = Object.fromEntries(Object.entries(values).filter(([key]) => !keys.includes(key)));
  const written = keys.map((key) => values[key]!.trim()).find((value) => value !== "") ?? "";
  // Clearing the pay ("remove the pay") is the writers' clear, as for any field.
  if (written === "") return { values: { ...rest, ...Object.fromEntries(keys.map((key) => [key, ""])) }, ask: null, refused: [] };
  const said = offerPayFromWords(words, answer);
  const modelAmount = amountsIn(written)[0]?.amount ?? null;
  const saidAmount = said ? (amountsIn(said.amount)[0]?.amount ?? null) : null;
  const key = keys[0]!;
  if (!said || modelAmount === null || saidAmount === null || Math.abs(saidAmount - modelAmount) > 0.001) {
    return {
      values: rest,
      ask: null,
      refused: [{ key, reason: `${written} is not a pay the manager said. Nothing was written to the pay. Ask the manager for the pay, the amount only, and whether it is per hour or per year.` }],
    };
  }
  if (said.kind === "unclear") {
    return {
      values: rest,
      ask: said.ask,
      refused: [{ key, reason: `The manager did not say per hour or per year. Nothing was written to the pay. Ask the manager exactly: "${said.ask}" Do not guess.` }],
    };
  }
  const other = said.key === OFFER_PAY_HOURLY_KEY ? OFFER_PAY_ANNUAL_KEY : OFFER_PAY_HOURLY_KEY;
  return { values: { ...rest, [said.key]: said.amount, [other]: "" }, ask: null, refused: [] };
}
