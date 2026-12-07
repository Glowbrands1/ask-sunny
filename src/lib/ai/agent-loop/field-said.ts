/**
 * ============================================================================
 * A REPLY THAT SAYS A CARD FIELD IS SET, HOWEVER THE FIELD'S NAME IS WRITTEN (HR, 4 Dec 2026)
 * ============================================================================
 *
 * Production, 3 Dec 2026: the manager's turn "quit because it was an environment in which she felt disrespected and
 * unappreciated." called no tool, and the reply said the field was set with no bold:
 *   Reason for Resignation: "Felt disrespected and unappreciated," as you said.
 * The checks that send such a reply back (`exit-read-back.ts`, `card-lines.ts`) read only "**<label>:**", so it went out,
 * and HR pressed Create on the card from the turn before: "the reason box was empty, so she had to type it herself."
 *
 * A field is said to be set when the form's own label (never a list of the model's phrasings) is written:
 *   - in any case, bold, italic or plain, with any spacing, hyphen or slash between its words;
 *   - with "Employee" in the label as the person's name or a pronoun ("How <P> resigned: Email.");
 *   - followed by a colon or a dash ("Reason for Resignation — second job"), by "is / was (now) (set to)" for a label
 *     of two words or more, or, bold and closed, by its value ("**<question label>** Yes");
 *   - or after "set / updated / changed / put / added / recorded / entered … the <label> to / as".
 * A question or a sentence that only names the field ("What is the Reason for Resignation?", "Tell me the reason for
 * resignation and I'll add it", "The Reason for Resignation field isn't one I can edit") sets nothing.
 */

export interface FieldSaid {
  /** The label as the caller listed it. */
  readonly label: string;
  /** What the reply says the field holds, without "as you said" and the quotes around it. */
  readonly value: string;
  /** Where the claim (its verb, label and value) sits in the line. */
  readonly start: number;
  readonly end: number;
}

export interface FieldSaidOptions {
  /** A closed bold label followed by its value with no colon ("**Reason for Resignation** Second job") is a claim. */
  readonly bareBold?: boolean;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/* "Employee" in a form's label: the person's name (one or two words) or a pronoun, as the reply writes it. */
const PERSON = "(?:the\\s+)?(?:employee|[\\p{L}'’-]+(?:\\s+[\\p{L}'’-]+)?)";
const SETTING_VERB = /(?:^|[^\p{L}\p{N}])(?:set|updated?|changed?|put|added?|recorded?|entered|noted|filled\s+in|saved)\s+(?:(?:the|their|her|his)\s+)?$/iu;

function labelSource(label: string): { source: string; words: number; question: boolean } {
  const bare = label.replace(/[*_]/g, "").trim();
  const words = bare.match(/[\p{L}\p{N}]+(?:[/'’][\p{L}\p{N}]+)*/gu) ?? [];
  const parts = words.map((word) => (/^employee$/i.test(word) ? PERSON : escape(word).replace(/\//g, "\\s*/\\s*")));
  return { source: parts.join("[\\s\\-]+"), words: words.length, question: bare.endsWith("?") };
}

/* The reply's value, without "…, as you said." and the quotes or commas around it. */
function cleanValue(raw: string): string {
  let value = raw.replace(/\*\*|__/g, "").trim();
  value = value.replace(/,?\s*(?:as|like)\s+you\s+(?:said|told\s+me|mentioned|wrote)\.?\s*$/i, "").trim();
  value = value.replace(/^["“'‘]\s*/, "").replace(/\s*[,;]?\s*["”'’]?[,;]?$/, (end) => (/["”'’]/.test(end) ? "" : end)).trim();
  return value.replace(/,$/, "").trim();
}

interface Found {
  readonly label: string;
  readonly start: number;
  readonly valueStart: number;
}

/** The fields one line of a reply says are set, in the order they appear. */
export function fieldsSaid(line: string, labels: readonly string[], options: FieldSaidOptions = {}): FieldSaid[] {
  const found: Found[] = [];
  const taken: Array<[number, number]> = [];
  /* Longest label first, so one inside another ("Policy" in "Policy Violated") never takes its place. */
  for (const label of [...labels].sort((a, b) => b.length - a.length)) {
    const { source, words, question } = labelSource(label);
    if (!source) continue;
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])([*_]{0,3})(${source})(\\??)([*_]{0,3})(?![\\p{L}\\p{N}])`, "giu");
    for (const match of line.matchAll(pattern)) {
      const at = match.index;
      const labelEnd = at + match[0].length;
      if (taken.some(([from, to]) => at < to && labelEnd > from)) continue;
      const open = match[1]!;
      const close = match[4]!;
      const after = line.slice(labelEnd);
      const before = line.slice(0, at);
      let valueAt: number | null = null;
      let start = at;
      const verb = SETTING_VERB.exec(before);
      const verbTo = /^\s+(?:to|as|with)\s+/i.exec(after);
      const colon = /^\s*:\s*[*_]{0,3}\s*/.exec(after);
      /* Never "=": the history's own stand-in line says what an earlier card held as '<label> = "<value>"' (`card-lines.ts`). */
      const dash = /^\s*[—–]\s*|^\s+-\s+/.exec(after);
      const isSet = /^\s+(?:is|was|has\s+been)\s+(?:now\s+)?(?:(?:set|updated|changed|recorded|saved)\s+(?:to|as)\s+)?/i.exec(after);
      const closedBold = open.length >= 2 && close.length >= 2;
      if (verb && verbTo) {
        valueAt = labelEnd + verbTo[0].length;
        start = at - verb[0].replace(/^[^\p{L}\p{N}]/u, "").length;
      } else if (colon) valueAt = labelEnd + colon[0].length;
      else if (dash) valueAt = labelEnd + dash[0].length;
      else if (closedBold && (question || options.bareBold) && /^\s*\S/.test(after)) valueAt = labelEnd + (/^\s*/.exec(after)?.[0].length ?? 0);
      else if (question && match[3] === "?" && /^\s+(?:yes|no|n\/a)\b/i.test(after)) valueAt = labelEnd + (/^\s*/.exec(after)?.[0].length ?? 0);
      else if (isSet && words >= 2 && !/^\s+(?:is|was)\s+(?:not|n't|blank|empty|missing|required)\b/i.test(after)) valueAt = labelEnd + isSet[0].length;
      if (valueAt === null) continue;
      taken.push([start, labelEnd]);
      found.push({ label, start, valueStart: valueAt });
    }
  }
  found.sort((a, b) => a.start - b.start);
  return found.map((said, index) => {
    const next = found[index + 1]?.start ?? line.length;
    const raw = line.slice(said.valueStart, Math.max(said.valueStart, next));
    /* A bold label later in the line ends the value, as it always did ("… Second job. **Policy:** …"). */
    const cut = raw.search(/\*\*[^*]+\*\*/);
    const value = (cut > 0 ? raw.slice(0, cut) : raw).trimEnd();
    return { label: said.label, value: cleanValue(value), start: said.start, end: said.valueStart + value.length };
  }).filter((said) => said.value !== "");
}
