import { isPageFooter } from "@/lib/ingestion/extract/pdf-sections";

import { stems } from "./account-words";
import type { ManualChunk, ManualSection } from "./official-policy-manual";

/**
 * ============================================================================
 * DIRECT POLICY QUOTES THE WHOLE SECTION, NEVER A PIECE OF IT (a manager's note to HR, 16 Dec 2026)
 * ============================================================================
 *
 * A Salon Director's deep-clean Corrective Action, "Policy would be standards of conduct": HR's approval queue got her
 * note "Policy was cut off by ask sunny, I copy and pasted." The pinned manual holds the Standards of Conduct across
 * chunks 36-39, and its heading's chunk ends after the list's first item. Direct policy was read from one chunk:
 *   - the chat card's Create on a loop card (`accountPassage`) quoted ONE bullet, "o Insubordination -the refusal to
 *     follow the directions of the manager.", with none of the rule around it;
 *   - every other path (`sectionWording`) quoted the opening rule and stopped at "o Failing to follow the policies and
 *     procedures of The Company", a list of one;
 * and a section that did reach past one chunk was cut at 700 characters, mid-list.
 *
 * With POLICY_SECTION_WHOLE_ENABLED on, the section is read from its heading through the chunks that continue it (no
 * heading of their own; the chunker's repeated overlap removed; page footers dropped) up to the manual's next heading.
 * A section that fits in `SECTION_QUOTE_CHARS` is quoted whole. A longer one that is a list ("o …" items, as the
 * Standards of Conduct) is quoted as the manual's opening rule, its first item, the items that share a word with the
 * account (`account-words.ts`; the employee's name not counted), and its closing sentence, with "…" where items are
 * left out, so the quote never ends inside the list. Anything else ends at a sentence (`verbatimExcerpt`). Every word
 * is the manual's own. Off, as before.
 */

/*
 * Every section of the JBA manual fits (the longest, Sexual and Other Forms of Harassment, is 3,790 characters), so
 * Direct policy is the whole section. Was 1,200 (18 Dec 2026): a sweep of every section of production's manual found
 * about twenty long ones (Harassment, Problem Resolution, Bereavement Leave, …) still cut at a sentence — the same
 * "policy was cut off" the manager reported. The field and the form hold any length (production holds 1,374). The
 * list fitting and sentence cut below are only for a section longer than any the manual has today.
 */
export const SECTION_QUOTE_CHARS = 4000;
/** How many chunks a section may run across. */
const MAX_CHUNKS = 8;
/** The shortest tail the chunker repeats at the top of the next chunk. */
const OVERLAP_MIN_CHARS = 24;
/** A list item as this manual prints it: "o " at a line's start, or after a sentence on the same line ("kind. o Theft"). */
const ITEM = /(?:^|\n|(?<=[.)])[ \t]+)o[ \t]+(?=[A-Z"“(])/g;
/** Wrapped lines of an item end on a word that cannot end a sentence. */
const WRAPS = /(?:,|\b(?:a|an|and|of|or|the|to|in|on|for|by|with|at|from|that|which|any|its|their|whether|including))\s*$/i;

/** Up to `max` characters, ending at a sentence where one ends in range (as `policy-citation.ts`'s `verbatimExcerpt`). */
function verbatimExcerpt(clean: string, max: number): string {
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const sentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"));
  return sentence > max * 0.4 ? cut.slice(0, sentence + 1) : `${cut.trimEnd()}…`;
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The headings a chunk starts. An older indexed manual has no `sections` list, only the chunk's `section` label (as
 * `findManualSection` reads it), so that label counts too (Codex review, 18 Dec 2026: without it Late Opening ran on
 * into the Texting and Dress Code sections).
 */
function headingsOf(chunk: ManualChunk): string[] {
  const listed = (chunk.sections ?? []).map((entry) => entry.heading.trim()).filter((heading) => heading !== "");
  if (listed.length > 0) return listed;
  const label = chunk.section?.trim() ?? "";
  return label === "" ? [] : [label];
}

function withoutFooters(text: string): string {
  return text
    .split("\n")
    .filter((line) => !isPageFooter(line))
    .join("\n");
}

/** Length of the longest tail of `previous` that `next` begins with, when it is long enough to be the chunker's overlap. */
function overlapLength(previous: string, next: string): number {
  const max = Math.min(previous.length, next.length);
  for (let length = max; length >= OVERLAP_MIN_CHARS; length -= 1) {
    if (previous.endsWith(next.slice(0, length))) return length;
  }
  return 0;
}

function joined(previous: string, next: string): string {
  const left = previous.trimEnd();
  const right = next.trimStart();
  const rest = right.slice(overlapLength(left, right)).trimStart();
  if (!left) return rest;
  if (!rest) return left;
  return `${left}\n${rest}`;
}

/**
 * The section's own text, from just after its heading through the chunks that continue it, up to the manual's next
 * heading. Null when the heading is not on its chunk.
 */
export function wholeSectionText(chunks: readonly ManualChunk[], section: Pick<ManualSection, "heading" | "chunkIndex">): string | null {
  const ordered = [...chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
  const at = ordered.findIndex((chunk) => chunk.chunkIndex === section.chunkIndex);
  if (at < 0) return null;
  const first = ordered[at]!;
  const words = section.heading.trim().split(/\s+/).map(escaped);
  if (words.length === 0) return null;
  const found = new RegExp(`${words.join("\\s+")}[ \\t]*:?`, "i").exec(first.content);
  if (!found) return null;
  const own = section.heading.trim().toLowerCase();
  const start = found.index + found[0].length;
  const nextIn = (chunk: ManualChunk, from: number) =>
    headingsOf(chunk)
      .filter((heading) => heading.toLowerCase() !== own)
      .map((heading) => chunk.content.toLowerCase().indexOf(heading.toLowerCase(), from))
      .filter((index) => index >= from)
      .reduce((min, index) => Math.min(min, index), chunk.content.length);
  const next = nextIn(first, start);
  let text = withoutFooters(first.content.slice(start, next));
  if (next < first.content.length) return text.trim();
  for (const chunk of ordered.slice(at + 1, at + MAX_CHUNKS)) {
    const theirs = headingsOf(chunk).filter((heading) => heading.toLowerCase() !== own);
    if (theirs.length > 0) {
      /*
       * A chunk that opens another section may still begin with this one's tail. Where the other heading is not printed
       * in it (a chunk labelled with another section), none of it is this section's.
       */
      const cut = nextIn(chunk, 0);
      if (cut > 0 && cut < chunk.content.length) text = joined(text, withoutFooters(chunk.content.slice(0, cut)));
      break;
    }
    /*
     * Only a chunk whose rows say it continues this section is read on (Codex review, 18 Dec 2026): a `sections` list (an
     * empty one: no heading starts in it) or this section's own `section` label. A chunk with neither, from a manual
     * indexed before either was kept, may start a heading nobody recorded, so the section ends before it.
     */
    if (!Array.isArray(chunk.sections) && (chunk.section?.trim().toLowerCase() ?? "") !== own) break;
    text = joined(text, withoutFooters(chunk.content));
  }
  return text.trim();
}

interface ListShape {
  readonly lead: string;
  readonly items: string[];
  readonly closing: string;
}

/** The section as a list: its opening rule, its items, and a closing sentence after the last item. Null when not a list. */
function listShape(text: string): ListShape | null {
  const starts = [...text.matchAll(ITEM)].map((match) => ({ at: match.index!, body: match.index! + match[0].length }));
  if (starts.length < 2) return null;
  const lead = text.slice(0, starts[0]!.at).trim();
  const items = starts.map((item, index) => `o ${text.slice(item.body, starts[index + 1]?.at ?? text.length).trim()}`);
  /* The last item's closing sentence: a following line that starts a new sentence, after a line that ends one. */
  const last = items[items.length - 1]!;
  const lines = last.split("\n");
  let closing = "";
  for (let index = 1; index < lines.length; index += 1) {
    const before = lines.slice(0, index).join("\n");
    const after = lines.slice(index).join("\n").trim();
    const open = (before.match(/\(/g) ?? []).length > (before.match(/\)/g) ?? []).length;
    if (/^[A-Z]/.test(lines[index]!.trim()) && !WRAPS.test(lines[index - 1]!) && !open && /[.!?]["”']?$/.test(after)) {
      closing = after;
      items[items.length - 1] = lines.slice(0, index).join("\n").trim();
      break;
    }
  }
  return lead === "" ? null : { lead, items, closing };
}

function normalized(text: string): string {
  return text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * A long list's quote: its opening rule, first item, the items that fit the account, and its closing, within
 * `SECTION_QUOTE_CHARS`. Null when the text is not a list, or when its opening, first item and closing alone are longer.
 */
function listQuote(clean: string, account?: string | null, employeeName?: string | null): string | null {
  const list = listShape(clean);
  if (!list) return null;
  const skip = stems(employeeName ?? "", new Set());
  const said = stems(account ?? "", skip);
  const scored = list.items.map((item, index) => ({ index, score: [...stems(item, skip)].filter((stem) => said.has(stem)).length }));
  /* The first item is the list's general rule ("Failing to follow the policies and procedures of The Company"). */
  let kept = scored.filter((item) => item.index === 0 || item.score > 0);
  const build = (indexes: readonly number[]): string => {
    const lines = [list.lead];
    let previous = -1;
    for (const index of indexes) {
      if (index > previous + 1) lines.push("…");
      lines.push(list.items[index]!);
      previous = index;
    }
    if (previous < list.items.length - 1) lines.push("…");
    if (list.closing) lines.push(list.closing);
    return lines.join("\n");
  };
  let quote = build(kept.map((item) => item.index));
  /* Over the limit: the items that share the fewest words go first, then the later ones; never the first item. */
  while (quote.length > SECTION_QUOTE_CHARS && kept.length > 1) {
    const drop = [...kept].slice(1).sort((a, b) => a.score - b.score || b.index - a.index)[0]!;
    kept = kept.filter((item) => item !== drop);
    quote = build(kept.map((item) => item.index));
  }
  return quote.length <= SECTION_QUOTE_CHARS ? quote : null;
}

/**
 * The quote Direct policy carries for a section's text: whole when it fits; a long list as its opening rule, first
 * item, the items that fit the account, and its closing; anything else to a sentence. Every word is the manual's.
 */
export function sectionQuote(text: string, account?: string | null, employeeName?: string | null): string {
  const clean = normalized(text);
  if (clean.length <= SECTION_QUOTE_CHARS) return clean;
  return listQuote(clean, account, employeeName) ?? verbatimExcerpt(clean, SECTION_QUOTE_CHARS);
}

/** The section's quote from the manual's rows, or null when the heading is not found. */
export function wholeSectionQuote(
  chunks: readonly ManualChunk[],
  section: Pick<ManualSection, "heading" | "chunkIndex">,
  account?: string | null,
  employeeName?: string | null,
): string | null {
  const text = wholeSectionText(chunks, section);
  if (text === null || text === "") return null;
  return sectionQuote(text, account, employeeName);
}

/**
 * A loop card's Create (`draft/route.ts`): the quote for a PLAIN heading ("Standards of Conduct"), fitted to the card's
 * account. Null, so the card keeps `accountPassage`, for a heading printed as a list title ("All Locations Dress Code:"),
 * a heading not found, and a long section that cannot be quoted whole or as a list within the limit.
 */
export function cardSectionQuote(
  chunks: readonly ManualChunk[],
  section: Pick<ManualSection, "heading" | "chunkIndex">,
  account: string,
  employeeName?: string | null,
): string | null {
  const chunk = chunks.find((entry) => entry.chunkIndex === section.chunkIndex);
  if (!chunk) return null;
  const printed = new RegExp(`${section.heading.trim().split(/\s+/).map(escaped).join("\\s+")}[ \\t]*:`, "i");
  if (printed.test(chunk.content)) return null;
  const text = wholeSectionText(chunks, section);
  if (text === null || text === "") return null;
  const clean = normalized(text);
  if (clean.length <= SECTION_QUOTE_CHARS) return clean;
  /*
   * Codex review (18 Dec 2026): a list whose opening, first item and closing alone pass the limit (Sexual and Other Forms
   * of Harassment) is not cut to its start here, which would drop the passage that fits the account: null, so the card
   * keeps `accountPassage`'s pick. Likewise a long section that is not a list.
   */
  return listQuote(clean, account, employeeName);
}
