/**
 * ============================================================================
 * NO CREATE BUTTON, NO "PRESS CREATE" (port from the sibling app: a manager's Corrective Action chat, 10–11 Dec 2026; FOLLOW_UP_ANSWER_KEEPS_CREATE_ENABLED)
 * ============================================================================
 *
 * Her card came back with no Create draft button (its date question was open), and the replies kept saying "press Create
 * when it looks right" and "look for **Create draft** on that card"; "there is no create draft button for me to press" got
 * "scroll down … try refreshing the page". A card that shows no Create button keeps showing none until it gets what it
 * waits for, so a reply over it never points at the button: every sentence that does is taken out, and the reply ends with
 * the one line that says what is missing (`createNotOfferedLine`).
 *
 * This reads the app's own button label in the assistant's reply ("Create", "Create draft"), never the manager's words.
 * The rail's "Create a form from this conversation" is another button, which is always there, and is left alone.
 */

/** A sentence that points at the card's Create button, by its label. */
const CREATE_BUTTON =
  /\*\*\s*Create(?:\s+draft)?\s*\*\*|\bCreate\s+draft\b|\bcreate\s+button\b|(?<=\S[ \t]+["“']?)Create\b(?!\s+a\s+form\s+from\s+this\s+conversation)/i;

/** The first word of a sentence may be "Create" ("Create a CA for …" quoted back) without naming the button. */
function pointsAtButton(sentence: string): boolean {
  const trimmed = sentence.trim();
  if (/^Create\b(?!\s+draft\b)/.test(trimmed)) return CREATE_BUTTON.test(trimmed.replace(/^Create\b/, ""));
  return CREATE_BUTTON.test(trimmed);
}

/**
 * The reply with every sentence that sends the manager to the Create button taken out, ending with `line` (once). A card
 * line ("**Policy:** …") is kept whole. Lines left empty go, and so do runs of blank lines.
 */
export function withoutCreatePrompt(text: string, line: string): string {
  const kept = (text ?? "").split("\n").map((row) => {
    if (row.includes(line)) return row;
    if (!pointsAtButton(row)) return row;
    const sentences = row.split(/(?<=[.!?])\s+(?=\S)/);
    return sentences.filter((sentence) => !pointsAtButton(sentence)).join(" ").trim();
  });
  const body = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (body.includes(line)) return body;
  return body ? `${body}\n\n${line}` : line;
}
