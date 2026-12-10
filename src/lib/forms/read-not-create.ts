/**
 * ============================================================================
 * A MANAGER WHO ASKS TO FIND FORMS ON FILE NEVER GETS A NEW CARD (READ_VERB_NOT_CREATE_ENABLED; Pau, 7 Dec 2026)
 * ============================================================================
 *
 * A district manager's "look for the exit form for <P>" and "recall <P>'s forms" were read as requests to make a form:
 * the rules book named only open / edit / put up / pull up / show me as words that bring a form on file to the screen,
 * so "look for", "recall", "find", "search", "dig up" started a new card. This reads the manager's message: a read verb
 * that governs a form word (or a possessive "<P>'s forms"), with no word that asks to make one. Mechanism only: no
 * company's form names, people or places (the form words are the generic ones both apps use).
 *
 * A false "no" is the old behaviour (the model decides); a false "yes" would refuse a real request, so the read verb must
 * open a clause (the message's start, after punctuation, or after "can you" / "please" / "I need you to" …) and reach a
 * form word within a few words, and any create word anywhere in the message wins.
 */

/** Words that put the read verb at the start of a request ("can you look for", "please recall", "I need you to find"). */
const LEAD = String.raw`(?:^|[.!?,;:\n]\s*|\b(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+|pls\s+)?|\b(?:please|pls|plz|kindly)\s+|\b(?:i\s+)?(?:need|want)\s+(?:you\s+)?to\s+|\bhelp\s+me\s+|\blet'?s\s+|\b(?:hey|hi)\b[^.!?\n]{0,30}?,?\s+)`;

/** Verbs that look for something that already exists. */
const READ_VERB = String.raw`(?:look(?:\s+for|\s+up|\s+into)?|search(?:\s+for)?|recall|dig\s+up|find|locate|pull\s+up|bring\s+up|show\s+me|get\s+me|lookup)`;

/** A form word: what the read verb must reach. */
const FORM_WORD = String.raw`(?:forms?|cas|ca|corrective\s+actions?|write[\s-]*ups?|writeups?|exits?|coachings?|terminations?|paperwork|warnings?)`;

/** The read verb, then a form word within a few words ("look for the exit form", "recall dana pruitt's forms"). */
const READ_ASK = new RegExp(String.raw`${LEAD}${READ_VERB}\b(?:\s+[\p{L}\p{N}'’/-]+){0,5}?\s+${FORM_WORD}\b`, "iu");

/** Questions about what is on file: "where is <P>'s exit form", "do we have a CA for <P>", "any forms on file for <P>". */
const ON_FILE_QUESTION = new RegExp(
  String.raw`(?:\bwhere(?:'s|\s+is|\s+are)\b(?:\s+[\p{L}\p{N}'’/-]+){0,5}?\s+${FORM_WORD}\b|\b(?:do|did)\s+(?:we|i|you)\s+have\b(?:\s+[\p{L}\p{N}'’/-]+){0,5}?\s+${FORM_WORD}\b|\bany(?:thing)?\b[^.!?\n]{0,40}\bon\s+file\b)`,
  "iu",
);

/**
 * Words that ask to make a form. "write" is one unless it is the noun ("<P>'s write up", "the write-up"); "file" only
 * as "file a/an" ("on file" is a read).
 */
const CREATE = new RegExp(
  String.raw`\b(?:create|make|draft|start|draw\s+up|fill\s+out|prepare|issue|new|another|need\s+an?|do\s+an?|file\s+an?)\b|(?<!(?:the|a|an|her|his|their|my|['’]s)\s+)\bwrite\b`,
  "iu",
);

/** A read verb on forms with no create word: the manager wants what is on file listed, not a new card. */
export function asksToReadNotCreate(text: string): boolean {
  const said = text.replace(/\s+/g, " ").trim();
  if (said === "") return false;
  if (CREATE.test(said)) return false;
  return READ_ASK.test(said) || ON_FILE_QUESTION.test(said);
}

/** A quote that asks to make a form: new_form_evidence counts against a read ask only when its words say so. */
export function asksToCreate(text: string): boolean {
  return CREATE.test(text.replace(/\s+/g, " "));
}
