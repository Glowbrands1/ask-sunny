/**
 * ============================================================================
 * IS THE MANAGER ASKING FOR A REWORD, OR TELLING WHAT HAPPENED? (a production chat, 22 Dec 2026)
 * ============================================================================
 *
 * Rewording is paused (batch G, G0), so a reword ask writes nothing. The words that ask for one also turn up in the
 * account itself. A manager pasted a whole coaching account that said leaders "are expected to exercise sound
 * professional judgment"; "sound professional" was read as "make it sound professional", and the account was refused
 * with "I can't reword the whole account … tell me what happened", every time it was sent.
 *
 *   - "sound professional <noun>" is an adjective before a noun ("sound professional judgment"), never the verb.
 *   - "a professional tone", "clean it up", "did not sound professional" and "make it better" in a clause that tells what someone did or is expected
 *     to do ("did not keep a professional tone", "was told to clean it up") are the account.
 *   - "reword" and "rephrase" always ask.
 */
const ALWAYS_ASKS = /\bre-?(?:word|phrase)/i;

/** "sound" as a verb: what follows "professional" or "better" is the end of the clause or a joining word, never a noun. */
const SOUNDS = /\bsound (?:more )?(?:professional|better)(?=\s*(?:$|[^\s\w])|\s+(?:please|pls|plz|and|but|or|so|than|to|for|in|on|when|if|because|thanks|thank|also|too|now|then|overall|before|without|while|with|as)\b)/i;

const ASKS = /\b(?:make (?:it|this|that)(?: sound)? (?:more )?(?:professional|better|cleaner)|clean (?:it|this|that) up|professional(?:ly)? word|(?:more )?professional tone)/i;

/** The clause tells what a person did, was told or is expected to do. "I asked you to …" speaks to the app. */
const TELLS = /\b(?:expected|fail(?:ed|s|ing)?|refus(?:ed|es|ing)|did(?: not|n['’]?t)|does(?: not|n['’]?t)|(?:told|asked|instructed|reminded|coached)(?! you\b)|maintain\w*|keep(?:s|ing)? (?:a|her|his|their|your)|kept|speak\w*|spoke|lack\w*)\b/i;

export function asksForReword(text: string): boolean {
  if (ALWAYS_ASKS.test(text)) return true;
  return text.split(/[.!?;,\n]+/).some((clause) => (SOUNDS.test(clause.trim()) || ASKS.test(clause)) && !TELLS.test(clause));
}
