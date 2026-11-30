/**
 * ============================================================================
 * A FIELD WRITTEN IN SECTIONS KEEPS ITS BLANK LINES (STEP_B_SECTION_SPACING_ENABLED)
 * ============================================================================
 *
 * QA's live draft test (Ask Bubbles production, Coaching Form v1, 8 Nov 2026; ported to Ask Sunny, which has the same
 * writer): after an edit, the blank lines between Observed / Expectation / Going Forward became single newlines. On: a
 * write keeps one blank line before each section heading when the field had them. Pure: the caller decides when the
 * flag applies. (Split out of #662 by QA, 12 Nov 2026; the add placement ships separately.)
 */

const HEADING = /^\s*(?:Observed|Observation|Expectations?|Going Forward|Plan|Follow[- ]?up)\s*:/i;
const OBSERVED = /^\s*(?:Observed|Observation)\s*:/i;

function lines(text: string): string[] {
  return (text ?? "").replace(/\r\n/g, "\n").split("\n");
}

/** One blank line before each section heading (but the first), when the field had them. */
export function withSectionSpacing(old: string, next: string): string {
  if (!/\n\s*\n\s*(?:Expectations?|Going Forward|Plan|Follow[- ]?up)\s*:/i.test(old ?? "")) return next;
  const all = lines(next);
  const out: string[] = [];
  for (const [index, line] of all.entries()) {
    if (index > 0 && HEADING.test(line) && !OBSERVED.test(line)) {
      while (out.length > 0 && out[out.length - 1]!.trim() === "") out.pop();
      if (out.length > 0) out.push("");
    }
    out.push(line);
  }
  return out.join("\n");
}

/*
 * ============================================================================
 * AN ADDED SENTENCE GLUED ONTO ANOTHER SECTION GOES UNDER OBSERVED (ADD_OUT_OF_OTHER_SECTIONS_ENABLED)
 * ============================================================================
 *
 * Ported from Ask Bubbles (1f481b675; QA's Bubbles round-16b live test, 10 Nov 2026): "can you add that she was reminded
 * of the policy" came back as the whole text with the new sentence glued onto the end of the Expectation paragraph
 * ("…unable to attend. <name> was reminded of the policy."). A whole-text write that is the old text with every section
 * in place, the same except for words added to the end of ONE section other than Observed: those words are an add, and
 * go under Observed when they read as an account (QA's ruling (b), as the sibling app's round 17q). Anything else (a
 * section reworded, two sections changed, Observed changed) is left as written. Pure: the caller decides when the flag
 * applies (`form-write.ts`, the one writer, which the agent loop's edit_form writes through).
 */

/** The field is written in sections: an Observed heading and another after it. */
export function hasSections(text: string): boolean {
  const all = lines(text);
  const at = all.findIndex((line) => OBSERVED.test(line));
  return at >= 0 && all.slice(at + 1).some((line) => HEADING.test(line));
}

/** The old text with the added lines at the end of its Observed section. */
export function addUnderObserved(old: string, added: string): string {
  const all = lines(old);
  const at = all.findIndex((line) => OBSERVED.test(line));
  const next = all.findIndex((line, index) => index > at && HEADING.test(line));
  if (at < 0 || next < 0) return `${old.trim()}\n${added.trim()}`;
  let end = next;
  while (end - 1 > at && all[end - 1]!.trim() === "") end -= 1;
  return [...all.slice(0, end), added.trim(), ...all.slice(end)].join("\n");
}

function squash(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/*
 * QA's ruling (b) in the sibling app (12 Nov 2026): only words that read as an account (what happened) go under
 * Observed. An expectation or instruction ("must…", "needs to…", "is expected to…", "<name> will…") is left where the
 * write put it.
 */
const EXPECTATION_OR_INSTRUCTION =
  /\b(?:must|needs?\s+to|should|ought\s+to|has\s+to|have\s+to|(?:is|are)\s+(?:expected|required)\s+to|going\s+forward)\b|^\s*(?:\S+\s+){0,2}will\b/i;

/** The added text reads as an account of what happened, not an expectation or an instruction. */
export function readsAsAccount(added: string): boolean {
  return added.trim() !== "" && !EXPECTATION_OR_INSTRUCTION.test(added.trim());
}

interface Section {
  readonly heading: string;
  readonly body: string;
}

function sectionsOf(text: string): Section[] | null {
  const out: { heading: string; body: string[] }[] = [];
  for (const line of lines(text)) {
    if (HEADING.test(line)) {
      const colon = line.indexOf(":");
      out.push({ heading: line.slice(0, colon + 1).trim().toLowerCase(), body: [line.slice(colon + 1)] });
    } else if (out.length > 0) out[out.length - 1]!.body.push(line);
    else if (line.trim() !== "") return null;
  }
  return out.length > 1 ? out.map((section) => ({ heading: section.heading, body: section.body.join("\n").trim() })) : null;
}

/** The words a whole-text write added to the end of one non-Observed section, or null. */
export function insertedInOtherSection(old: string, next: string): string | null {
  if (!hasSections(old)) return null;
  const was = sectionsOf(old);
  const now = sectionsOf(next);
  if (!was || !now || was.length !== now.length) return null;
  let extra: string | null = null;
  for (const [index, section] of was.entries()) {
    const other = now[index]!;
    if (other.heading !== section.heading) return null;
    const before = squash(section.body);
    const after = squash(other.body);
    if (before === after) continue;
    if (OBSERVED.test(section.heading) || extra !== null || !after.startsWith(`${before} `)) return null;
    const words = other.body.split(/\s+/).filter(Boolean);
    const kept = section.body.split(/\s+/).filter(Boolean).length;
    extra = words.slice(kept).join(" ").trim();
  }
  return extra && /[\p{L}]/u.test(extra) ? extra : null;
}
