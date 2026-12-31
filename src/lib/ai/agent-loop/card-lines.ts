/**
 * ============================================================================
 * A CARD COMES ONLY FROM propose_form (port of Ask Bubbles #1038: its QA's live re-run 2, 22 Nov 2026, "saved ≠ card")
 * ============================================================================
 *
 * Found in Ask Bubbles, the same code in Sunny. On the turns that stated a fact ("payroll is not deductable", "verbal
 * warning", "previous coaching: …", more examples for the Observation) the model called no tool and wrote the reply in card
 * form ("**Is payroll deduct applicable?** No, as you said.", "**Observation of Offense:** … Multiple times …"). The card
 * under it never changed, so Create saved the card without them. Some of those replies ended with the loop's own history
 * note ("[app note: this reply showed a card built with propose_form]"), copied from the earlier card replies the model is
 * shown, and the manager saw it.
 *
 *   CARD LINES   a line under one of the card's own labels, the ones the rules book tells the model to write, anywhere in
 *                the line. Labels of the app's own card, not a list of the manager's phrasings.
 *   HISTORY      the model's history shows an earlier card reply's card lines as one "[card shown under this reply: …]"
 *                line, so it has no card reply to imitate; the card itself is on the manager's screen, unchanged.
 *   CHECK        (`run.ts`) on a turn with no card call, a card line goes back once; if it comes back it is left out.
 *   APP NOTES    "[app note: …]" is the app's, never the manager's: it is never shown.
 */

import { EXIT_CARD_LABELS } from "./exit-read-back";
import { fieldsSaid } from "./field-said";

/**
 * The incident forms' own labels for the account. "Details of Coaching" was not one until the daily scan of 31 Dec 2026: a reply
 * wrote it over a card that held no account, on turns that called no tool, and nothing sent the reply back.
 */
export const ACCOUNT_LINE_LABELS: readonly string[] = ["Observation of Offense", "Details of Coaching"];

export const CARD_LINE_LABELS: readonly string[] = [
  ...ACCOUNT_LINE_LABELS,
  "Prior actions",
  "Policy",
  "Type of Warning",
  "Is payroll deduct applicable?",
  "Payroll deduction amount",
  "Job title",
  "Action Plan",
  /* The exit form's own labels (`exit-read-back.ts`), as Ask Bubbles lists them: an exit card line on a turn with no card call is a card nobody proposed too. */
  ...EXIT_CARD_LABELS,
];


export interface CardLine {
  readonly label: string;
  readonly line: string;
  /** What the line says the field holds. */
  readonly value: string;
}

/**
 * The reply's lines that carry a card label as a line's label ("**<label>:** …" or "**<label>**: …"; a question label such
 * as "**Is payroll deduct applicable?** No" needs no colon), anywhere in the line. A bold label word in a sentence ("the
 * **Policy** it cites") is no card line. HR (4 Dec 2026): the label however it is written, bold or not ("Type of Warning:
 * Verbal Warning", "I've set the type of warning to Verbal"; `field-said.ts`).
 */
export function cardLines(reply: string): CardLine[] {
  const out: CardLine[] = [];
  for (const line of reply.split("\n")) {
    const said = fieldsSaid(line, CARD_LINE_LABELS)[0];
    if (said) out.push({ label: said.label, line, value: said.value });
  }
  return out;
}

/** The reply without its card lines (or only those under `labels`). */
export function withoutCardLines(reply: string, labels: readonly string[] = CARD_LINE_LABELS): string {
  const drop = new Set(cardLines(reply).filter((line) => labels.includes(line.label)).map((line) => line.line));
  return reply.split("\n").filter((line) => !drop.has(line)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** The text without the app's own notes ("[app note: …]"): never the manager's to see. */
export function withoutAppNotes(text: string): string {
  /* Port of Ask Bubbles #1058 (U21 round 3): the history's "[card shown under this reply: …]" line is the app's too, never shown if copied. */
  return text.replace(/[ \t]*\[(?:app note:|card shown under this reply:)[^\]\n]*\]/gi, "").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Port of Ask Bubbles #1058 (its QA's live round 3, 22 Nov 2026, U21 T10–T12): with a card reply's lines reduced to
 * "[card shown: <form>]", the model no longer knew what the card on screen held. It called propose_form with only the field
 * it was changing ("previous coaching: …" → prior_actions alone), so the card lost its account, policy and prior actions.
 * The stand-in line says what the card held, as data (label = "value", never a bold card line), from the app's own card
 * lines in that reply; ", as you said" is the reply's wording, not the card's.
 */
function heldOnCard(reply: string): string {
  return cardLines(reply)
    .map(({ label, value }) => {
      return value ? `${label} = "${value.replace(/"/g, "'").replace(/[[\]]/g, "")}"` : "";
    })
    .filter(Boolean)
    .join("; ");
}

/**
 * An earlier reply as the model's history shows it: no app notes, and a card reply's card lines as one stand-in line.
 *
 * Daily scan, 31 Dec 2026: "<P>'s last day worked is now saved as 12/27/2026. Just confirming: …" is one line holding a card
 * label, so it was left out whole and the reply became an empty message. The API refuses one, so every later message in
 * that chat failed. A reply that is nothing but card lines is kept as it was written.
 */
export function historyReply(content: string, cardForm: string | null): string {
  const bare = withoutAppNotes(content);
  if (!cardForm) return withoutCardLines(bare) || bare;
  const held = heldOnCard(bare);
  return `${withoutCardLines(bare)}\n\n[card shown under this reply: ${cardForm}, made by propose_form; the card itself is on the manager's screen${held ? `; it held: ${held}` : ""}]`;
}
