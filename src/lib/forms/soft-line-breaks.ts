/**
 * SOFT_LINE_BREAK_JOINED_ENABLED (Pau, 7 Dec 2026; default off; same flag in both apps). A manager's message pasted or
 * typed on a phone can break a sentence across lines: "<P> posted in⏎Woven asking if anyone could cover her shift due to
 * a family emergency." The card's added facts split each message on line breaks, so the Issue read "…; <P> posted in;
 * <P> sent a text message …" and the rest of the sentence was lost (a live Corrective Action, 19 Nov 2026).
 *
 * A line break is joined to a space only where it cannot end a sentence: the line ends on a word that never ends one
 * ("in", "to", "the", "and", "with", …), or the next line starts in lower case. A line ending in . ! ? : or ; and a list
 * line ("- …", "* …", "1. …") stay their own lines.
 */
const NEVER_ENDS = /\b(?:a|an|the|in|on|at|to|for|from|of|with|by|into|onto|about|through|via|and|or|but|nor|so|that|which|who|whom|whose|because|since|as|if|than|her|his|their|my|our|your|is|was|were|are|be|been|had|has|have|did|does|do|not|no|very|asking|said|told|posted)$/i;
const LIST_LINE = /^(?:[-*•]|\d+[.)])\s/;

export function joinSoftLineBreaks(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    const last = out.length > 0 ? out[out.length - 1]! : null;
    const soft =
      last !== null &&
      last !== "" &&
      line !== "" &&
      !/[.!?:;]$/.test(last) &&
      !LIST_LINE.test(line) &&
      !LIST_LINE.test(last) &&
      (NEVER_ENDS.test(last) || /^[a-z]/.test(line));
    if (soft) out[out.length - 1] = `${last} ${line}`;
    else out.push(line);
  }
  return out.join("\n");
}
