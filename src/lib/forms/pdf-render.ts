import { deflateSync } from "node:zlib";

import { imageAssetBytes, resolveImageAsset, type ImageAsset } from "./assets";
import {
  answerStatementText,
  displayDate,
  fieldsForVariant,
  interpolate,
  mergeFieldText,
  renderDocument,
  type FormBlock,
  type FormDocument,
  type FormDocumentStyle,
  type FormVariant,
} from "./document";
import { LEADING, PAGE, SIZE, pageLayout, type PageLayout } from "./paper";
import { decodePng } from "./png";
import {
  PRIOR_MSB_CA_NONE_KEY,
  PRIOR_MSB_CA_NONE_OPTION,
  parsePriorMsbCaRows,
  withDerivedFieldValues,
} from "./msb-ca";
import { closingForDisplay } from "./required-closing";
import { revisionMarkText, type RevisionMark } from "./revision-history";

/**
 * THE STRUCTURED RENDERER — the document engine that produces the actual PDF.
 *
 * The supplied reference PDFs carry NO AcroForm fields (checked in Phase 0 and
 * re-checked by `pdf-inspect.test.ts`), so there is nothing to fill by field
 * name. A generated form is therefore DRAWN from the published template version
 * and the values on the form, which is also what makes the output correct by
 * construction: it renders the same blocks the manager filled, in the same
 * order, from the same version.
 *
 * WRITTEN DIRECTLY RATHER THAN THROUGH A PDF LIBRARY. Every candidate library
 * still leaves the layout — wrapping, page breaks, checkbox rows, signature
 * rules — to be written by hand, so a dependency would have bought the object
 * model and nothing else, on a feature that handles HR records. What it costs
 * is the width tables below; what it buys is no third-party code in the path
 * that renders an employee's disciplinary record.
 *
 * WHAT MUST NOT APPEAR ON THE PAGE, and is asserted in the tests:
 *   AI FILLS / FILLED BY HAND chips — editor furniture, not document content
 *   any editor control, sidebar or top bar
 *   the instructions an administrator sees above the editor
 * The printed form is the corporate document: white paper, black section bars,
 * ruled lines, empty signature lines. The Ask Sunny theme stops at the browser.
 */

/* --------------------------------------------------------- font metrics --- */

/**
 * Helvetica and Helvetica-Bold advance widths, in 1/1000 em, for ASCII 32–126.
 *
 * The standard 14 fonts need no embedding, but a viewer only knows how to DRAW
 * them — it will not wrap a paragraph. These tables are what let this code
 * measure a string before it commits to a line, which is the whole of text
 * layout.
 */
const HELVETICA_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

const HELVETICA_BOLD_WIDTHS = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

/**
 * Times-Roman and Times-Bold, the standard faces, ASCII 32–126.
 *
 * Used only when a version asks for a serif body or a serif footer. A form
 * that does not ask is measured and drawn in Helvetica, as before.
 */
const TIMES_ROMAN_WIDTHS = [
  250, 333, 408, 500, 500, 833, 778, 180, 333, 333, 500, 564, 250, 333, 250, 278,
  500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 278, 278, 564, 564, 564, 444,
  921, 722, 667, 667, 722, 611, 556, 722, 722, 333, 389, 722, 611, 889, 722, 722,
  556, 722, 667, 556, 611, 722, 722, 944, 722, 722, 611, 333, 278, 333, 469, 500,
  333, 444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500, 278, 778, 500, 500,
  500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 480, 200, 480, 541,
];

const TIMES_BOLD_WIDTHS = [
  250, 333, 555, 500, 500, 1000, 833, 278, 333, 333, 500, 570, 250, 333, 250, 278,
  500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 333, 333, 570, 570, 570, 500,
  930, 722, 667, 722, 722, 667, 611, 778, 778, 389, 500, 778, 667, 944, 722, 778,
  611, 778, 722, 556, 667, 722, 722, 1000, 722, 722, 667, 333, 278, 333, 581, 500,
  333, 500, 556, 444, 556, 444, 333, 556, 556, 278, 333, 556, 278, 833, 556, 500,
  556, 556, 444, 389, 333, 556, 500, 722, 500, 500, 444, 394, 220, 394, 520,
];

type FontName = "regular" | "bold" | "serif" | "serif-bold";

/**
 * How far a ruled line sits BELOW the baseline of the text on it, in points at
 * a 10pt body.
 *
 * The deepest descenders in these two faces reach 218/1000 em below the
 * baseline — `g`, `y` and `j` in Helvetica — which is 2.18pt at 10pt body
 * type. The rule used to be drawn 3pt down, so half a point of white separated
 * a `g` from a 0.6pt line and the rule read as a strike-through: the words sat
 * IN the line rather than on it, which is what a manager reported alongside
 * the overflow. 4.5pt leaves the descender clear by about two points, which is
 * how a ruled form is set.
 */
const RULE_DROP = 4.5;

function charWidth(code: number, font: FontName): number {
  const table =
    font === "bold"
      ? HELVETICA_BOLD_WIDTHS
      : font === "serif"
        ? TIMES_ROMAN_WIDTHS
        : font === "serif-bold"
          ? TIMES_BOLD_WIDTHS
          : HELVETICA_WIDTHS;
  if (code < 32 || code > 126) return table[0];
  return table[code - 32];
}

function fontResource(font: FontName): string {
  switch (font) {
    case "bold":
      return "/F2";
    case "serif":
      return "/F3";
    case "serif-bold":
      return "/F4";
    default:
      return "/F1";
  }
}

export function textWidth(text: string, size: number, font: FontName = "regular"): number {
  let total = 0;
  for (const char of asciiOnly(text)) total += charWidth(char.charCodeAt(0), font);
  return (total * size) / 1000;
}

/**
 * The standard 14 fonts are WinAnsi, and this document is drawn without an
 * embedded font — so a curly quote or an em dash would print as the wrong
 * glyph. Rather than let a manager's pasted text come out mangled, the
 * characters that actually turn up in this content are folded to their ASCII
 * equivalents and anything else becomes a plain question mark, which is
 * visibly a substitution rather than a silent wrong letter.
 */
export function asciiOnly(text: string): string {
  return text
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/·/g, "-")
    .replace(/…/g, "...")
    // The First Round interview's "✔ / X" column: WinAnsi has no tick glyph.
    .replace(/[✓✔]/g, "Tick")
    .replace(/ /g, " ")
    .replace(/[^\x20-\x7E\n]/g, "?");
}

/**
 * Greedy wrap. Long unbreakable tokens are hard-split rather than overflowing.
 *
 * `font` IS NOT OPTIONAL, and that is the point. It used to default to
 * "regular" while the values on a form print in bold — so every filled
 * sentence was measured in the narrower face and drawn in the wider one, and
 * the last word or two of a wrapped line hung out past the ruled line and, on
 * a long paragraph, past the right margin of the page. Requiring the face here
 * makes that mismatch a compile error rather than something you find on a
 * printed disciplinary record.
 */
export function wrapText(
  text: string,
  maxWidth: number,
  size: number,
  font: FontName,
): string[] {
  const source = asciiOnly(text);
  const lines: string[] = [];

  for (const paragraph of source.split("\n")) {
    if (paragraph.trim() === "") {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (textWidth(candidate, size, font) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      if (textWidth(word, size, font) <= maxWidth) {
        line = word;
        continue;
      }
      // A single token wider than the column: split it rather than run off the
      // page. Happens with pasted URLs and long employee identifiers.
      let chunk = "";
      for (const char of word) {
        if (textWidth(chunk + char, size, font) > maxWidth) {
          lines.push(chunk);
          chunk = char;
        } else {
          chunk += char;
        }
      }
      line = chunk;
    }
    if (line) lines.push(line);
  }

  return lines;
}

/* ------------------------------------------------------------ the sheet --- */

/*
 * The page geometry is imported, not declared. It is shared with the on-screen
 * document canvas so the paper an administrator edits and the paper that comes
 * out of the printer are the same paper. See `lib/forms/paper.ts`.
 */

interface Op {
  /** Content-stream fragment, already positioned. */
  draw: string;
}

class Page {
  ops: Op[] = [];
  constructor(public readonly index: number) {}
}

/**
 * THE VISUAL DECISIONS FOR ONE RENDER, RESOLVED ONCE.
 *
 * Built from the version's stored style, with the defaults that reproduce the
 * page this renderer drew before the style model existed. Every drawing
 * function reads it off the sheet, so nothing in this file ever asks which
 * template it is rendering.
 */
interface Layout extends PageLayout {
  headingStyle: "bar" | "rule";
  letterhead: "chip" | "centered" | "banner";
  signatureLayout: "inline" | "ruled" | "labeled";
  /** A stored date value as this version prints it. Identity unless the style asks. */
  date: (value: string) => string;
  /** The brand address line, when this version is a letter. */
  letterFooter: string | null;
  /** A full-width footer image replaces the address line. */
  footerBanner: boolean;
  bodyFace: "sans" | "serif";
  letterFooterFace: "sans" | "serif";
  auditFooter: "standard" | "none";
  draftMark: "footer" | "watermark";
}

function layoutFor(style: FormDocumentStyle | undefined): Layout {
  return {
    ...pageLayout(style?.margins),
    headingStyle: style?.headingStyle ?? "bar",
    letterhead: style?.letterhead ?? "chip",
    signatureLayout: style?.signatureLayout ?? "inline",
    date: (value) => displayDate(value, style),
    letterFooter: style?.letterFooter?.trim() || null,
    footerBanner: Boolean(style?.footerBanner?.assetKey),
    bodyFace: style?.bodyFace === "serif" ? "serif" : "sans",
    letterFooterFace: style?.letterFooterFace === "serif" ? "serif" : "sans",
    auditFooter: style?.auditFooter === "none" ? "none" : "standard",
    draftMark: style?.draftMark === "watermark" ? "watermark" : "footer",
  };
}

/** An image placed on a page, resolved to samples a PDF can carry. */
interface PlacedImage {
  id: string;
  width: number;
  height: number;
  rgb: Uint8Array;
  /** A JPEG, embedded as DCTDecode instead of flattened RGB. */
  jpeg?: Uint8Array;
  /** Drawn on every page. Absent means the first page only. */
  repeat?: boolean;
  x: number;
  y: number;
  drawWidth: number;
  drawHeight: number;
}

function escapeText(text: string): string {
  return asciiOnly(text)
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

class Sheet {
  pages: Page[] = [new Page(0)];
  images: PlacedImage[] = [];
  y: number;
  /** Points reserved under a full-width banner. Zero unless this version has one. */
  bannerClearance = 0;
  /** Points reserved above a full-width footer image. Zero unless this version has one. */
  footerClearance = 0;

  /** The lowest the body may sit. A footer image raises it; otherwise the margin. */
  contentFloor(): number {
    return Math.max(this.layout.margin.bottom, this.footerClearance);
  }

  constructor(readonly layout: Layout) {
    this.y = this.contentTop();
  }

  /** Where body text starts. A banner replaces the top margin; everything else keeps it. */
  contentTop(): number {
    if (this.bannerClearance > 0) return PAGE.height - this.bannerClearance;
    return PAGE.height - this.layout.margin.top;
  }

  /** Places an image on the FIRST page, in absolute page coordinates. */
  place(image: Omit<PlacedImage, "id">): void {
    this.images.push({ ...image, id: `/Im${this.images.length + 1}` });
  }

  get page(): Page {
    return this.pages[this.pages.length - 1];
  }

  newPage(): void {
    this.pages.push(new Page(this.pages.length));
    this.y = this.contentTop();
  }

  /** Starts a new page when the next thing would not fit above the footer. */
  ensure(height: number): void {
    if (this.y - height < this.contentFloor()) this.newPage();
  }

  /**
   * Starts a new page rather than splitting the next `height` of drawing.
   *
   * `ensure` breaks a block wherever the page runs out, which put "Further
   * violations may result in" at the foot of page 1 and "additional action."
   * alone at the top of page 2 — a sentence of an acknowledgement broken over
   * the fold. Something that would not fit on an empty page either is left to
   * flow and break as before, so this can never loop.
   */
  keepWhole(height: number): void {
    if (this.y - height >= this.contentFloor()) return;
    const page = this.contentTop() - this.contentFloor();
    if (height > page) return;
    this.newPage();
  }

  text(value: string, x: number, size: number, font: FontName, color = "0 0 0"): void {
    this.page.ops.push({
      draw: `BT ${color} rg ${fontResource(font)} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${this.y.toFixed(2)} Tm (${escapeText(value)}) Tj ET`,
    });
  }

  rect(x: number, y: number, width: number, height: number, fill: string): void {
    this.page.ops.push({
      draw: `${fill} rg ${x.toFixed(2)} ${y.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re f`,
    });
  }

  line(x1: number, y1: number, x2: number, y2: number, width = 0.6, gray = "0.55"): void {
    this.page.ops.push({
      draw: `${gray} G ${width} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`,
    });
  }

  box(x: number, y: number, size: number): void {
    this.page.ops.push({
      draw: `0.25 G 0.9 w ${x.toFixed(2)} ${y.toFixed(2)} ${size.toFixed(2)} ${size.toFixed(2)} re S`,
    });
  }

  /**
   * A CHECK MARK, which is a different statement from a cross.
   *
   * `tick` below draws an X, and on every other form in the library that is
   * the only mark there is — a box is either selected or it is not. An
   * expectation checklist has TWO mark columns whose meanings are opposites,
   * so drawing the same glyph in both would make a form that says an
   * expectation is simultaneously a strength and a weakness, and print it
   * identically either way. The reference marks them with a Wingdings check
   * and a Wingdings cross; this is the check.
   */
  check(x: number, y: number, size: number): void {
    const pad = size * 0.2;
    const left = x + pad;
    const mid = x + size * 0.42;
    const right = x + size - pad;
    const low = y + pad * 1.2;
    const high = y + size - pad;
    this.page.ops.push({
      draw: `0 G 1.4 w ${left.toFixed(2)} ${(y + size * 0.5).toFixed(2)} m ${mid.toFixed(2)} ${low.toFixed(2)} l ${right.toFixed(2)} ${high.toFixed(2)} l S`,
    });
  }

  /** A ticked box: two strokes, so it reads as marked by a person. */
  tick(x: number, y: number, size: number): void {
    const pad = size * 0.22;
    this.page.ops.push({
      draw: `0 G 1.3 w ${(x + pad).toFixed(2)} ${(y + pad).toFixed(2)} m ${(x + size - pad).toFixed(2)} ${(y + size - pad).toFixed(2)} l S ${(x + pad).toFixed(2)} ${(y + size - pad).toFixed(2)} m ${(x + size - pad).toFixed(2)} ${(y + pad).toFixed(2)} l S`,
    });
  }
}

/**
 * THE TWO FACES ON THE PAPER.
 *
 * A label is the printed form talking; a value is what someone put on it, and
 * it prints bold so a filed page reads at a glance. Helvetica-Bold is up to 8%
 * wider than Helvetica, so which of these a piece of text is decides both how
 * it is drawn AND how it is measured. Every wrap below names one of them.
 */
const LABEL_FONT: FontName = "regular";
const VALUE_FONT: FontName = "bold";

/* --------------------------------------------------------------- values --- */

export interface RenderValues {
  values: Record<string, string>;
  checked: Record<string, string[]>;
}

export interface RenderMeta {
  templateName: string;
  templateVersion: number;
  employeeName: string;
  formDate: string;
  locationName?: string | null;
  /** Printed in the footer so a filed page can be traced to its record. */
  reference?: string | null;
  status: "draft" | "finalized" | "revised";
  /**
   * What this record supersedes and what superseded it
   * (`FORM_REVISIONS_ENABLED`), printed under the footer on every page so a
   * superseded original never prints like a current record. Absent, the
   * footer is exactly what it always was.
   */
  revisionMarks?: readonly RevisionMark[];
}

/* SIZE and LEADING come from `paper.ts` too — see the note above PAGE. */

/**
 * A section heading, in whichever of the two official treatments this version
 * uses.
 *
 *   bar   a black band with white centred type — the EPPs, the Corrective
 *         Action Form, the hiring forms, and every version written before the
 *         style model.
 *   rule  centred black type over a hairline across the page, which is how
 *         the business's own Word documents set a heading.
 *
 * Both are centred on the same content width, so a version can change its mind
 * without anything else on the page moving.
 */
function drawSection(sheet: Sheet, label: string): void {
  const { margin, contentWidth } = sheet.layout;

  /*
   * A heading is never the last thing on a page. It keeps the room two lines
   * of whatever follows it would need, so the bar and the start of its section
   * travel together.
   */
  sheet.keepWhole(34 + 2 * LEADING);

  if (sheet.layout.headingStyle === "rule") {
    sheet.ensure(32);
    sheet.y -= 6;
    const size = SIZE.section + 1.5;
    const width = textWidth(label, size, "bold");
    sheet.text(label, margin.left + (contentWidth - width) / 2, size, "bold");
    sheet.y -= 6;
    // A filled sliver rather than a stroke: the source rule is 0.48pt, thinner
    // than a stroke renders predictably at screen zoom.
    sheet.rect(margin.left, sheet.y, contentWidth, 0.5, "0 0 0");
    sheet.y -= 14;
    return;
  }

  sheet.ensure(34);
  const height = 18;
  sheet.rect(margin.left, sheet.y - height + 5, contentWidth, height, "0 0 0");
  sheet.y -= height - 8;
  const width = textWidth(label, SIZE.section, "bold");
  sheet.text(label, margin.left + (contentWidth - width) / 2, SIZE.section, "bold", "1 1 1");
  sheet.y -= 16;
}

/**
 * A labelled ruled line: `Employee Name ______________`.
 *
 * The label sits inline with the value while it fits in its share of the
 * column. A label too long for that share takes its own wrapped lines above a
 * full-width rule instead — the old code clamped where the value STARTED but
 * still drew the whole label, so a question like "What do you feel is the most
 * important skill for a District Manager to possess?" was overprinted by the
 * answer written on top of it. Several EPP questions are a full sentence, and
 * longer again once a variant's role name is interpolated into them.
 */
function drawValueLine(
  sheet: Sheet,
  label: string,
  value: string,
  x: number,
  width: number,
): void {
  const labelWidth = textWidth(label, SIZE.label, LABEL_FONT) + 8;

  if (labelWidth > width * 0.55) {
    for (const line of wrapText(label, width, SIZE.label, LABEL_FONT)) {
      sheet.ensure(LEADING);
      sheet.text(line, x, SIZE.label, LABEL_FONT);
      sheet.y -= LEADING;
    }
    drawRuledValue(sheet, value, x, width);
    return;
  }

  sheet.text(label, x, SIZE.label, LABEL_FONT);
  const valueX = x + labelWidth;
  drawRuledValue(sheet, value, valueX, x + width - valueX);
}

/**
 * Wrapped value text, each line sitting on its own rule.
 *
 * The one place a value is measured and drawn, so the width it was wrapped to
 * and the width it is ruled to are the same number by construction.
 */
function drawRuledValue(sheet: Sheet, value: string, x: number, width: number): void {
  // An unanswered field still gets its rule — a blank ruled line is where the
  // conversation happens — so there is always at least one line to draw.
  const lines = wrapText(value, width, SIZE.body, VALUE_FONT);
  if (lines.length === 0) lines.push("");
  lines.forEach((line, index) => {
    if (index > 0) {
      sheet.y -= LEADING;
      sheet.ensure(LEADING);
    }
    sheet.text(line, x, SIZE.body, VALUE_FONT);
    sheet.line(x, sheet.y - RULE_DROP, x + width, sheet.y - RULE_DROP);
  });
}

function letterFont(face: "sans" | "serif", bold: boolean): FontName {
  if (face === "serif") return bold ? "serif-bold" : "serif";
  return bold ? "bold" : "regular";
}

/**
 * A letter paragraph: serif body, an underlined heading, or an indented dash.
 *
 * Only a version that asks for a serif body, or a paragraph that names a
 * role, comes through here. Every other paragraph keeps the drawing below.
 */
function drawLetterText(
  sheet: Sheet,
  role: "heading" | "bullet" | "tight" | undefined,
  text: string,
): void {
  const face = sheet.layout.bodyFace === "serif" ? "serif" : "sans";
  const font = letterFont(face, role === "heading");
  const size = face === "serif" ? 11 : SIZE.body;
  const leading = face === "serif" ? 16 : LEADING;
  const { margin, contentWidth } = sheet.layout;

  if (role === "heading") {
    sheet.y -= 14;
    sheet.ensure(leading + 6);
    sheet.text(text, margin.left, size, font);
    const width = textWidth(text, size, font);
    sheet.line(margin.left, sheet.y - 2, margin.left + Math.min(width, contentWidth), sheet.y - 2, 0.7, "0");
    sheet.y -= leading + 4;
    return;
  }

  const indent = role === "bullet" ? 22 : 0;
  const hang = role === "bullet" ? 14 : 0;
  const lines = wrapText(text, contentWidth - indent - hang, size, font);
  if (lines.length === 0) lines.push("");
  lines.forEach((line, index) => {
    sheet.ensure(leading);
    if (line) sheet.text(line, margin.left + indent + (index > 0 ? hang : 0), size, font);
    sheet.y -= leading;
  });
  sheet.y -= role === "bullet" ? 7 : role === "tight" ? 1 : 12;
}

/**
 * A repeatable two-column list (prior MSB CAs). One blank row when nothing is
 * stored, so the printed form still has the lines to fill by hand. When None
 * is ticked there is nothing to fill, and a blank row would print under a
 * ticked "None in the last 3 months".
 */
function drawEntryList(
  sheet: Sheet,
  label: string,
  columns: readonly { key: string; label: string; input: "text" | "date" }[],
  raw: string,
  placeholder: boolean,
): void {
  const stored = parsePriorMsbCaRows(raw);
  if (stored.length === 0 && !placeholder) return;
  for (const line of wrapText(label, sheet.layout.contentWidth, SIZE.label, LABEL_FONT)) {
    sheet.ensure(LEADING);
    sheet.text(line, sheet.layout.margin.left, SIZE.label, LABEL_FONT);
    sheet.y -= LEADING;
  }
  const rows = stored.length > 0 ? stored : [{ detail: "", signed: "" }];
  const gutter = 10;
  const width = (sheet.layout.contentWidth - gutter * (columns.length - 1)) / columns.length;
  for (const row of rows) {
    sheet.ensure(LEADING + 8);
    const startY = sheet.y;
    let lowest = startY;
    columns.forEach((column, index) => {
      sheet.y = startY;
      const rawValue = column.key === "signed" ? row.signed : column.key === "detail" ? row.detail : "";
      const text = column.input === "date" ? sheet.layout.date(rawValue) : rawValue;
      drawValueLine(sheet, column.label, text, sheet.layout.margin.left + index * (width + gutter), width);
      lowest = Math.min(lowest, sheet.y);
    });
    sheet.y = lowest - LEADING;
  }
}

function drawBlock(
  sheet: Sheet,
  block: FormBlock,
  values: RenderValues,
  variant: FormVariant | null,
): void {
  switch (block.kind) {
    case "letterhead": {
      // The banner is the letterhead. It is placed on the page, not drawn as type.
      if (sheet.layout.letterhead === "banner") break;

      const { margin, contentWidth } = sheet.layout;
      const brand = asciiOnly(block.brand);

      if (sheet.layout.letterhead === "centered") {
        /*
         * The masthead of the business's own document: the form's name, then
         * the brand beneath it, both centred. The logo is not drawn here — it
         * is anchored to the page corner in `renderFormPdf`, exactly as it is
         * anchored to the page in the Word source, so it does not move when
         * this block does.
         */
        sheet.ensure(52);
        const titleWidth = textWidth(block.title, SIZE.title + 1, "bold");
        sheet.text(
          block.title,
          margin.left + (contentWidth - titleWidth) / 2,
          SIZE.title + 1,
          "bold",
        );
        sheet.y -= 18;
        // Printed exactly as the version stores it. The Word source sets the
        // subtitle in title case, so the version stores it that way rather than
        // the renderer second-guessing anyone's brand.
        const brandWidth = textWidth(brand, SIZE.section + 1.5, "bold");
        sheet.text(brand, margin.left + (contentWidth - brandWidth) / 2, SIZE.section + 1.5, "bold");
        sheet.y -= 26;
        break;
      }

      sheet.ensure(46);
      const chipWidth = textWidth(brand, SIZE.small, "bold") + 22;
      sheet.rect(margin.left, sheet.y - 6, chipWidth, 20, "0 0 0");
      sheet.text(brand, margin.left + 11, SIZE.small, "bold", "1 1 1");
      sheet.text(block.title, margin.left + chipWidth + 16, SIZE.title, "bold");
      sheet.y -= 30;
      break;
    }

    case "section":
      drawSection(sheet, block.label);
      break;

    case "paragraph":
    case "acknowledgement": {
      if (sheet.layout.bodyFace === "serif" || (block.kind === "paragraph" && block.role)) {
        drawLetterText(sheet, block.kind === "paragraph" ? block.role : undefined, block.text);
        break;
      }
      const lines = wrapText(block.text, sheet.layout.contentWidth, SIZE.body, "regular");
      // An acknowledgement is what the employee is signing under. It is not
      // split over a page break.
      sheet.keepWhole(lines.length * LEADING);
      for (const line of lines) {
        sheet.ensure(LEADING);
        sheet.text(line, sheet.layout.margin.left, SIZE.body, "regular");
        sheet.y -= LEADING;
      }
      sheet.y -= 4;
      break;
    }

    case "note": {
      // Guidance for whoever fills the form in person. Kept small and grey so
      // it reads as an instruction rather than as part of the record.
      const lines = wrapText(block.text, sheet.layout.contentWidth, SIZE.small, "regular");
      for (const line of lines) {
        sheet.ensure(11);
        sheet.text(line, sheet.layout.margin.left, SIZE.small, "regular", "0.4 0.4 0.4");
        sheet.y -= 11;
      }
      sheet.y -= 4;
      break;
    }

    case "field": {
      sheet.ensure(LEADING + 8);
      if (block.field.entryList) {
        const noneOn = (values.checked[PRIOR_MSB_CA_NONE_KEY] ?? []).includes(PRIOR_MSB_CA_NONE_OPTION);
        drawEntryList(
          sheet,
          block.field.label,
          block.field.entryList.columns,
          values.values[block.field.key] ?? "",
          !noneOn,
        );
        sheet.y -= 4;
        break;
      }
      const stored = values.values[block.field.key] ?? "";
      /*
       * A CLOSING THE VERSION REQUIRES IS ON THE PAGE, whatever the stored
       * value says — appended if missing, never twice, and printed alone on a
       * blank form. Only versions that declare one; every form filed before
       * that prints byte-identically. See `required-closing.ts`.
       */
      const raw = block.field.requiredClosing
        ? closingForDisplay(stored, block.field.requiredClosing)
        : stored;
      const value = block.field.input === "date" ? sheet.layout.date(raw) : raw;
      if (block.field.input === "long_text") {
        /*
         * The label is wrapped rather than printed as one line: the phone
         * prescreen asks "Are you willing to use our services as part of your
         * Sun Tan City uniform? (Must agree to UV, Sunless and Spa usage to
         * proceed with employment)", which is half a page wider than the paper.
         */
        for (const line of wrapText(block.field.label, sheet.layout.contentWidth, SIZE.label, LABEL_FONT)) {
          sheet.ensure(LEADING);
          sheet.text(line, sheet.layout.margin.left, SIZE.label, LABEL_FONT);
          sheet.y -= LEADING;
        }
        const lines = value ? wrapText(value, sheet.layout.contentWidth - 8, SIZE.body, VALUE_FONT) : [""];
        // Room to write by hand: a field that asks for several entries keeps
        // its ruled lines even when the typed value is shorter.
        while (block.field.minLines && lines.length < block.field.minLines) lines.push("");
        for (const line of lines) {
          sheet.ensure(LEADING);
          sheet.text(line, sheet.layout.margin.left + 4, SIZE.body, VALUE_FONT);
          sheet.line(sheet.layout.margin.left, sheet.y - RULE_DROP, sheet.layout.margin.left + sheet.layout.contentWidth, sheet.y - RULE_DROP);
          sheet.y -= LEADING;
        }
      } else {
        drawValueLine(sheet, block.field.label, value, sheet.layout.margin.left, sheet.layout.contentWidth);
        sheet.y -= LEADING;
      }
      sheet.y -= 4;
      break;
    }

    case "field_row": {
      sheet.ensure(LEADING + 8);
      const columns = Math.max(1, block.fields.length);
      const columnWidth = (sheet.layout.contentWidth - 20) / columns;
      /*
       * ======================================================================
       * THE GUTTER SHRINKS AS THE COLUMNS MULTIPLY
       * ======================================================================
       *
       * A FIXED 10pt GUTTER RAN OFF THE PAGE at four columns and further at
       * five: the widths reserve 20pt of slack in total, and n columns need
       * n-1 gutters, so from four columns on the gutters were spending slack
       * the widths had not left. The TSD plan's productivity rows have FIVE
       * metrics and "Average Club Dollar" was drawn 12pt past the right
       * margin.
       *
       * TWO AND THREE COLUMNS ARE UNCHANGED, to the point. The slack divides
       * to 20 and to 10, and `min` holds both at the 10 they already had — so
       * every form published before this renders byte-identically, and only
       * the rows that did not fit move.
       */
      const gutter = Math.min(10, 20 / Math.max(1, columns - 1));
      const startY = sheet.y;
      let lowest = startY;
      block.fields.forEach((field, index) => {
        sheet.y = startY;
        const raw = values.values[field.key] ?? "";
        drawValueLine(
          sheet,
          field.label,
          field.input === "date" ? sheet.layout.date(raw) : raw,
          sheet.layout.margin.left + index * (columnWidth + gutter),
          columnWidth,
        );
        lowest = Math.min(lowest, sheet.y);
      });
      sheet.y = lowest - LEADING - 2;
      break;
    }

    case "checkbox_group": {
      const selected = new Set(values.checked[block.key] ?? []);
      const columns = block.columns;
      const columnWidth = sheet.layout.contentWidth / columns;
      const boxSize = 8.5;

      /*
       * ======================================================================
       * THE QUESTION A GROUP ASKS IS PART OF THE PRINTED FORM
       * ======================================================================
       *
       * `label` was drawn by the editor and never by this renderer, so every
       * group that IS a question printed as bare boxes: the Resignation/Exit
       * Form's six yes/no questions came out as "Yes No" six times with
       * nothing to say what was being answered, and the prescreen's "Are you
       * at least 18 years old?" the same. Groups with no label — Type of
       * Coaching, Topic of Coaching, the separation options — print exactly as
       * before.
       *
       * A SHORT ANSWER SET SITS BESIDE ITS QUESTION, the way the source forms
       * lay it out ("Written notice attached? ☐Yes ☐No"): up to three options
       * that each fit a slot of the right-hand column. Anything longer keeps
       * the question on its own line(s) above the options.
       */
      if (block.label) {
        const { margin, contentWidth } = sheet.layout;
        const slot = 64;
        const answersWidth = slot * block.options.length;
        const beside =
          block.options.length <= 3 &&
          block.options.every(
            (option) => textWidth(option.label, SIZE.body, "regular") + boxSize + 10 <= slot,
          );

        if (beside) {
          const labelLines = wrapText(block.label, contentWidth - answersWidth - 16, SIZE.label, LABEL_FONT);
          sheet.keepWhole(labelLines.length * LEADING + 4);
          sheet.ensure(LEADING + 4);
          const rowY = sheet.y;
          labelLines.forEach((line, lineIndex) => {
            sheet.text(line, margin.left, SIZE.label, LABEL_FONT);
            if (lineIndex < labelLines.length - 1) sheet.y -= 11;
          });
          const answersX = margin.left + contentWidth - answersWidth;
          block.options.forEach((option, column) => {
            const x = answersX + column * slot;
            sheet.y = rowY;
            sheet.box(x, sheet.y - 1, boxSize);
            if (selected.has(option.key)) sheet.tick(x, sheet.y - 1, boxSize);
            sheet.text(option.label, x + boxSize + 6, SIZE.body, "regular");
          });
          sheet.y = rowY - LEADING - (labelLines.length - 1) * 11 - 4;
          break;
        }

        for (const line of wrapText(block.label, contentWidth, SIZE.label, LABEL_FONT)) {
          sheet.ensure(LEADING);
          sheet.text(line, margin.left, SIZE.label, LABEL_FONT);
          sheet.y -= LEADING;
        }
      }

      for (let index = 0; index < block.options.length; index += columns) {
        const row = block.options.slice(index, index + columns);
        sheet.ensure(LEADING + 4);
        const rowY = sheet.y;
        let usedLines = 1;

        row.forEach((option, column) => {
          const x = sheet.layout.margin.left + column * columnWidth;
          sheet.y = rowY;
          sheet.box(x, sheet.y - 1, boxSize);
          if (selected.has(option.key)) sheet.tick(x, sheet.y - 1, boxSize);
          const lines = wrapText(
            option.label,
            columnWidth - boxSize - 14,
            SIZE.body,
            "regular",
          );
          lines.forEach((line, lineIndex) => {
            sheet.text(line, x + boxSize + 6, SIZE.body, "regular");
            if (lineIndex < lines.length - 1) sheet.y -= 11;
          });
          usedLines = Math.max(usedLines, lines.length);
        });

        sheet.y = rowY - LEADING - (usedLines - 1) * 11;
      }
      sheet.y -= 4;
      break;
    }

    /*
     * ========================================================================
     * THE EXPECTATIONS, WITH TWO MARK COLUMNS AND A THIRD STATE THAT PRINTS
     * ========================================================================
     *
     * A row nobody marked prints TWO EMPTY BOXES, which is the document saying
     * "not evaluated" rather than the page hiding a question. That is the
     * whole reason this is not two checkbox groups: on paper, an expectation
     * appears once, and its answer is in the columns beside it.
     */
    case "expectation_checklist": {
      const succeeding = new Set(values.checked[block.successKey] ?? []);
      const improving = new Set(values.checked[block.improvementKey] ?? []);
      const { margin, contentWidth } = sheet.layout;
      const boxSize = 8.5;
      const gap = 10;
      const textX = margin.left + 2 * boxSize + 2 * gap;

      if (block.label) {
        for (const line of wrapText(block.label, contentWidth, SIZE.label, LABEL_FONT)) {
          sheet.ensure(LEADING);
          sheet.text(line, margin.left, SIZE.label, LABEL_FONT);
          sheet.y -= LEADING;
        }
      }

      /*
       * THE KEY, DRAWN RATHER THAN SPELLED. The page's own marks are the only
       * honest legend — the renderer writes WinAnsi, so a Wingdings check
       * copied out of the source document would print as nothing at all.
       */
      sheet.ensure(LEADING + 4);
      sheet.box(margin.left, sheet.y - 1, boxSize);
      sheet.check(margin.left, sheet.y - 1, boxSize);
      /*
       * WHAT THE TWO MARKS MEAN ON THIS FORM. Successes and improvements
       * everywhere but the TSD plan's re-evaluation, which marks the same
       * three states — met, not met, not yet reviewed — over its objectives.
       */
      const successLabel = block.successLabel ?? "Mark areas of success";
      const improvementLabel = block.improvementLabel ?? "Mark areas needing improvement";
      sheet.text(successLabel, margin.left + boxSize + 6, SIZE.small, "regular");
      const legendSplit =
        margin.left + boxSize + 6 + textWidth(successLabel, SIZE.small, "regular") + 18;
      sheet.box(legendSplit, sheet.y - 1, boxSize);
      sheet.tick(legendSplit, sheet.y - 1, boxSize);
      sheet.text(improvementLabel, legendSplit + boxSize + 6, SIZE.small, "regular");
      sheet.y -= LEADING + 4;

      for (const option of block.options) {
        const lines = wrapText(
          option.label,
          margin.left + contentWidth - textX,
          SIZE.body,
          "regular",
        );
        sheet.ensure(LEADING + (lines.length - 1) * 11);
        sheet.box(margin.left, sheet.y - 1, boxSize);
        if (succeeding.has(option.key)) sheet.check(margin.left, sheet.y - 1, boxSize);
        sheet.box(margin.left + boxSize + gap, sheet.y - 1, boxSize);
        if (improving.has(option.key)) sheet.tick(margin.left + boxSize + gap, sheet.y - 1, boxSize);

        const rowY = sheet.y;
        lines.forEach((line, lineIndex) => {
          sheet.text(line, textX, SIZE.body, "regular");
          if (lineIndex < lines.length - 1) sheet.y -= 11;
        });
        sheet.y = rowY - LEADING - (lines.length - 1) * 11;
      }
      sheet.y -= 4;
      break;
    }

    /*
     * ========================================================================
     * THE OBJECTIVE TABLE — CATEGORY, WHAT IT MEANS, AND THE PLAN FOR IT
     * ========================================================================
     *
     * Three columns on the paper form. The category and the objective are the
     * FORM talking — fixed text, identical on every copy — and the plan is the
     * only part anybody writes. A row with no plan still prints its category
     * and objective over a ruled line, because an objective nobody planned
     * against is a thing the review conversation is for.
     */
    case "objective_rows": {
      const { margin, contentWidth } = sheet.layout;
      const categoryWidth = contentWidth * 0.22;
      const planX = margin.left + categoryWidth + 12;
      const planWidth = margin.left + contentWidth - planX;

      if (block.label) {
        for (const line of wrapText(block.label, contentWidth, SIZE.label, LABEL_FONT)) {
          sheet.ensure(LEADING);
          sheet.text(line, margin.left, SIZE.label, LABEL_FONT);
          sheet.y -= LEADING;
        }
        sheet.y -= 2;
      }

      for (const row of block.rows) {
        const category = wrapText(row.category, categoryWidth, SIZE.body, "bold");
        const objective = wrapText(row.objective, categoryWidth, SIZE.small, "regular");
        const value = (values.values[row.key] ?? "").trim();
        const plan = value ? wrapText(value, planWidth, SIZE.body, VALUE_FONT) : [""];

        const leftLines = category.length + objective.length;
        sheet.keepWhole(Math.max(leftLines, plan.length + 1) * LEADING + 10);

        const top = sheet.y;
        /* The category and its objective, down the left. */
        for (const line of category) {
          sheet.text(line, margin.left, SIZE.body, "bold");
          sheet.y -= LEADING;
        }
        for (const line of objective) {
          sheet.text(line, margin.left, SIZE.small, "regular", "0.35 0.35 0.35");
          sheet.y -= 10;
        }
        const leftBottom = sheet.y;

        /* The plan, ruled, down the right. */
        sheet.y = top;
        sheet.text(block.planLabel, planX, SIZE.small, "regular", "0.35 0.35 0.35");
        sheet.y -= LEADING;
        for (const line of plan) {
          sheet.text(line, planX, SIZE.body, VALUE_FONT);
          sheet.line(planX, sheet.y - RULE_DROP, planX + planWidth, sheet.y - RULE_DROP);
          sheet.y -= LEADING;
        }

        sheet.y = Math.min(leftBottom, sheet.y) - 6;
        sheet.ensure(LEADING);
      }
      sheet.y -= 2;
      break;
    }

    /*
     * ========================================================================
     * THE APPENDIX: THE SAME VALUES, GATHERED, AND SAID NOT TO BE THE FORM
     * ========================================================================
     *
     * Every line here is an ECHO of a value printed above, so there is nothing
     * this sheet can say that the official pages do not. It carries no rules
     * and no signature lines, because it is not signed — the note says so in
     * the document's own words rather than in this renderer's.
     *
     * AN EMPTY ENTRY IS OMITTED. A ruled blank belongs on a form, where it is
     * where the conversation happens; on a summary sheet it reads as an
     * omission somebody should have caught.
     */
    case "draft_details": {
      const { margin, contentWidth } = sheet.layout;
      drawSection(sheet, block.label);

      for (const line of wrapText(block.note, contentWidth, SIZE.small, "regular")) {
        sheet.ensure(LEADING);
        sheet.text(line, margin.left, SIZE.small, "regular", "0.35 0.35 0.35");
        sheet.y -= LEADING;
      }
      sheet.y -= 4;

      for (const entry of block.entries) {
        const value = (values.values[entry.key] ?? "").trim();
        if (value === "") continue;

        sheet.ensure(LEADING);
        sheet.text(entry.label, margin.left, SIZE.label, "bold");
        sheet.y -= LEADING;

        for (const paragraph of value.split("\n")) {
          const text = paragraph.trim();
          if (text === "") continue;
          for (const line of wrapText(text, contentWidth - 8, SIZE.body, "regular")) {
            sheet.ensure(LEADING);
            sheet.text(line, margin.left + 8, SIZE.body, "regular");
            sheet.y -= LEADING;
          }
        }
        sheet.y -= 4;
      }
      break;
    }

    /*
     * ========================================================================
     * EACH ANSWER AS A LABELLED LINE, IN THE SAME SENTENCE THE SCREEN SHOWS
     * ========================================================================
     *
     * Drawn exactly like a text field — label, then the value on its rule — so
     * the Exit Form's Details section reads as one run of labelled lines with
     * the fields beside it. The sentence comes from `answerStatementText`, the
     * function both on-screen views call, and an unanswered line keeps its
     * blank rule for the manager to complete by hand.
     */
    case "answer_statements": {
      for (const line of block.lines) {
        sheet.ensure(LEADING + 8);
        drawValueLine(
          sheet,
          line.label,
          answerStatementText(line, values.checked),
          sheet.layout.margin.left,
          sheet.layout.contentWidth,
        );
        sheet.y -= LEADING + 4;
      }
      break;
    }

    case "numbered_list": {
      for (const line of wrapText(block.label, sheet.layout.contentWidth, SIZE.label, LABEL_FONT)) {
        sheet.ensure(LEADING);
        sheet.text(line, sheet.layout.margin.left, SIZE.label, LABEL_FONT);
        sheet.y -= LEADING;
      }
      sheet.y -= 2;

      /*
       * The reference forms draft the FIRST line and leave the rest ruled for
       * the conversation. A drafted value that arrives as several lines fills
       * downward; a single line fills only line 1. Either way every numbered
       * line is printed, because the blank ones are where the meeting happens.
       */
      const raw = values.values[block.key] ?? "";
      const entries = raw
        .split("\n")
        .map((entry) => entry.trim())
        .filter(Boolean);

      for (let index = 0; index < block.count; index += 1) {
        sheet.ensure(LEADING);
        const number = `${index + 1}.`;
        sheet.text(number, sheet.layout.margin.left + 6, SIZE.body, "regular");
        const textX = sheet.layout.margin.left + 26;
        const entry = entries[index] ?? "";
        if (entry) {
          const [first, ...rest] = wrapText(entry, sheet.layout.contentWidth - 32, SIZE.body, VALUE_FONT);
          sheet.text(first ?? "", textX, SIZE.body, VALUE_FONT);
          sheet.line(textX, sheet.y - RULE_DROP, sheet.layout.margin.left + sheet.layout.contentWidth, sheet.y - RULE_DROP);
          for (const line of rest) {
            sheet.y -= LEADING;
            sheet.ensure(LEADING);
            sheet.text(line, textX, SIZE.body, VALUE_FONT);
            sheet.line(textX, sheet.y - RULE_DROP, sheet.layout.margin.left + sheet.layout.contentWidth, sheet.y - RULE_DROP);
          }
        } else {
          sheet.line(textX, sheet.y - RULE_DROP, sheet.layout.margin.left + sheet.layout.contentWidth, sheet.y - RULE_DROP);
        }
        sheet.y -= LEADING + 2;
      }
      sheet.y -= 2;
      break;
    }

    case "signature_row": {
      /*
       * ALWAYS BLANK. Two ruled lines and their captions, and nothing that
       * could ever carry a value — a signature block has no field key at all,
       * so there is no path by which anything could be printed here.
       */
      const { margin, contentWidth } = sheet.layout;

      if (sheet.layout.signatureLayout === "labeled") {
        const face = sheet.layout.bodyFace === "serif" ? "serif" : "sans";
        const font = letterFont(face, false);
        const size = face === "serif" ? 11 : SIZE.body;
        sheet.y -= 18;
        sheet.ensure(22);
        const signature = block.label;
        const date = block.dateLabel;
        sheet.text(signature, margin.left, size, font);
        const signatureLabelWidth = textWidth(signature, size, font);
        const dateLabelWidth = textWidth(date, size, font);
        const dateX = margin.left + contentWidth * 0.56;
        const lineY = sheet.y - 1;
        sheet.line(margin.left + signatureLabelWidth + 8, lineY, dateX - 14, lineY, 0.6, "0");
        sheet.text(date, dateX, size, font);
        sheet.line(dateX + dateLabelWidth + 8, lineY, margin.left + contentWidth * 0.92, lineY, 0.6, "0");
        sheet.y -= 20;
        break;
      }

      const signatureWidth = contentWidth * 0.58;
      const dateX = margin.left + signatureWidth + 20;

      if (sheet.layout.signatureLayout === "ruled") {
        /*
         * The Word source leaves a WRITING LINE above the rule and puts the
         * caption underneath it, so the rule is the line you sign on rather
         * than a underscore beneath a label. Same two columns either way.
         */
        sheet.ensure(46);
        sheet.y -= 16;
        sheet.line(margin.left, sheet.y, margin.left + signatureWidth, sheet.y, 0.5, "0");
        sheet.line(dateX, sheet.y, margin.left + contentWidth, sheet.y, 0.5, "0");
        sheet.y -= 12;
        sheet.text(block.label, margin.left, SIZE.label, "bold");
        sheet.text(block.dateLabel, dateX, SIZE.label, "bold");
        sheet.y -= 22;
        break;
      }

      sheet.ensure(34);
      sheet.line(margin.left, sheet.y, margin.left + signatureWidth, sheet.y, 0.8, "0.2");
      sheet.line(dateX, sheet.y, margin.left + contentWidth, sheet.y, 0.8, "0.2");
      sheet.y -= 11;
      sheet.text(block.label, margin.left, SIZE.small, "regular", "0.35 0.35 0.35");
      sheet.text(block.dateLabel, dateX, SIZE.small, "regular", "0.35 0.35 0.35");
      sheet.y -= 20;
      break;
    }

    case "page_break":
      sheet.newPage();
      break;

    case "reference": {
      sheet.ensure(30);
      sheet.text(block.label.toUpperCase(), sheet.layout.margin.left, SIZE.small, "bold", "0.3 0.3 0.3");
      sheet.y -= 14;
      for (const paragraph of block.body) {
        for (const line of wrapText(paragraph, sheet.layout.contentWidth - 12, SIZE.body, "regular")) {
          sheet.ensure(LEADING);
          sheet.text(line, sheet.layout.margin.left + 8, SIZE.body, "regular");
          sheet.y -= LEADING;
        }
        sheet.y -= 4;
      }
      sheet.y -= 2;
      break;
    }

    default: {
      // Exhaustiveness: a new block kind must be given a drawing, not skipped.
      const exhaustive: never = block;
      throw new Error(`No PDF drawing for block ${JSON.stringify(exhaustive)}`);
    }
  }

  void variant;
}

function draftWatermark(): string {
  const size = 68;
  const label = "DRAFT";
  const width = textWidth(label, size, "bold");
  const cos = 0.70711;
  const sin = 0.70711;
  const cx = PAGE.width / 2;
  const cy = PAGE.height / 2 - 8;
  const tx = cx - cos * (width / 2) + sin * (size * 0.32);
  const ty = cy - sin * (width / 2) - cos * (size * 0.32);
  return `q 0.84 0.84 0.84 rg BT /F2 ${size} Tf ${cos.toFixed(5)} ${sin.toFixed(5)} ${(-sin).toFixed(5)} ${cos.toFixed(5)} ${tx.toFixed(2)} ${ty.toFixed(2)} Tm (${label}) Tj ET Q`;
}

function drawFooter(sheet: Sheet, meta: RenderMeta): void {
  if (sheet.layout.auditFooter === "none") {
    /*
     * A letter has the brand address and, while it is still a draft, a light
     * watermark. The gray template line (name, DRAFT, version, page count)
     * is the form's audit footer, and these letters do not carry it.
     */
    sheet.pages.forEach((page) => {
      if (sheet.layout.draftMark === "watermark" && meta.status === "draft") {
        page.ops.unshift({ draw: draftWatermark() });
      }
      if (sheet.layout.footerBanner || !sheet.layout.letterFooter) return;
      const brand = asciiOnly(sheet.layout.letterFooter);
      const serif = sheet.layout.letterFooterFace === "serif";
      const size = serif ? 9 : SIZE.footer;
      const brandWidth = textWidth(brand, size, serif ? "serif" : "regular");
      const brandX = (PAGE.width - brandWidth) / 2;
      page.ops.push({
        draw: `BT 0 0 0 rg ${serif ? "/F3" : "/F1"} ${size} Tf 1 0 0 1 ${brandX.toFixed(2)} 28 Tm (${escapeText(brand)}) Tj ET`,
      });
    });
    return;
  }

  const total = sheet.pages.length;
  const marks = (meta.revisionMarks ?? [])
    .map((mark) => asciiOnly(revisionMarkText(mark, sheet.layout.date)))
    .join("  |  ");
  sheet.pages.forEach((page, index) => {
    /*
     * The separator is an ASCII bar, not a middot. No font is embedded, so a
     * middot printed as "?" on the first proof — a small thing that made a
     * finished-looking document look broken.
     */
    const left = [
      meta.templateName,
      meta.employeeName,
      sheet.layout.date(meta.formDate),
      meta.status === "draft" ? "DRAFT" : null,
    ]
      .filter(Boolean)
      .join("  |  ");
    const right = `Template v${meta.templateVersion}${meta.reference ? `  |  ${meta.reference}` : ""}  |  Page ${index + 1} of ${total}`;

    page.ops.push({
      draw: `BT 0.45 0.45 0.45 rg /F1 ${SIZE.footer} Tf 1 0 0 1 ${sheet.layout.margin.left} 36 Tm (${escapeText(left)}) Tj ET`,
    });
    const width = textWidth(right, SIZE.footer);
    page.ops.push({
      draw: `BT 0.45 0.45 0.45 rg /F1 ${SIZE.footer} Tf 1 0 0 1 ${(PAGE.width - sheet.layout.margin.right - width).toFixed(2)} 36 Tm (${escapeText(right)}) Tj ET`,
    });
    if (sheet.layout.letterFooter) {
      const brand = asciiOnly(sheet.layout.letterFooter);
      const brandWidth = textWidth(brand, SIZE.footer);
      const brandX = (PAGE.width - brandWidth) / 2;
      page.ops.push({
        draw: `BT 0.35 0.35 0.35 rg /F1 ${SIZE.footer} Tf 1 0 0 1 ${brandX.toFixed(2)} 52 Tm (${escapeText(brand)}) Tj ET`,
      });
    }
    page.ops.push({
      draw: `0.8 G 0.5 w ${sheet.layout.margin.left} 48 m ${PAGE.width - sheet.layout.margin.right} 48 l S`,
    });
    /*
     * THE REVISION MARK, below the footer line and in bold, on every page: a
     * page separated from the rest in a binder still says it was replaced.
     */
    if (marks) {
      page.ops.push({
        draw: `BT 0.15 0.15 0.15 rg /F2 ${SIZE.footer} Tf 1 0 0 1 ${sheet.layout.margin.left} 24 Tm (${escapeText(marks)}) Tj ET`,
      });
    }
  });
}

/* ------------------------------------------------------------ assembly --- */

/**
 * Assembles the file.
 *
 * BYTES, NOT A STRING. Everything a form draws used to be ASCII, so the whole
 * document could be built up as text and encoded once at the end. An image
 * stream is arbitrary binary and would be mangled by UTF-8 encoding, so the
 * document is now assembled as byte chunks and the ASCII parts are encoded on
 * the way in. Same output for a form with no images, down to the byte.
 */
function pdfFrom(pages: Page[], images: PlacedImage[], usesSerif: boolean): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    length += bytes.byteLength;
  };
  const push = (text: string) => pushBytes(encoder.encode(text));
  const object = (index: number, body: string) => {
    offsets[index] = length;
    push(`${index} 0 obj\n${body}\nendobj\n`);
  };
  /** An object whose stream body is binary rather than text. */
  const streamObject = (index: number, dictionary: string, stream: Uint8Array) => {
    offsets[index] = length;
    push(`${index} 0 obj\n<< ${dictionary} /Length ${stream.byteLength} >>\nstream\n`);
    pushBytes(stream);
    push("\nendstream\nendobj\n");
  };

  push("%PDF-1.4\n");

  const pageIds = pages.map((_, index) => 4 + index * 2);
  const catalogId = 1;
  const pagesId = 2;
  const fontRegularId = 3;
  const fontBoldId = 4 + pages.length * 2;
  const fontSerifId = fontBoldId + 1;
  const fontSerifBoldId = fontBoldId + 2;
  const imageIds = images.map((_, index) => (usesSerif ? fontSerifBoldId : fontBoldId) + 1 + index);
  /*
   * A mark without `repeat` is placed on the FIRST page only. A banner sets
   * `repeat` and is drawn on every page. The XObject dictionary is named on
   * a page only when that page paints an image, so a form with no repeating
   * image keeps the resource line it has always had.
   */
  const xobjects = images.length
    ? ` /XObject << ${images.map((image, index) => `${image.id} ${imageIds[index]} 0 R`).join(" ")} >>`
    : "";
  const fontDict = usesSerif
    ? `/Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R /F3 ${fontSerifId} 0 R /F4 ${fontSerifBoldId} 0 R >>`
    : `/Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >>`;

  object(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  object(
    pagesId,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`,
  );
  object(fontRegularId, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");

  pages.forEach((page, index) => {
    const contentId = pageIds[index] + 1;
    /*
     * Images go down FIRST, so type and rules always sit on top of the mark
     * rather than under it. `cm` scales the unit square the image occupies to
     * the size and position it was placed at.
     */
    const drawn = images.filter((image) => image.repeat || index === 0);
    const stream = [
      ...drawn.map(
        (image) =>
          `q ${image.drawWidth.toFixed(2)} 0 0 ${image.drawHeight.toFixed(2)} ${image.x.toFixed(2)} ${image.y.toFixed(2)} cm ${image.id} Do Q`,
      ),
      ...page.ops.map((op) => op.draw),
    ].join("\n");
    object(
      pageIds[index],
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] ` +
        `/Resources << ${fontDict}${drawn.length > 0 ? xobjects : ""} >> ` +
        `/Contents ${contentId} 0 R >>`,
    );
    object(contentId, `<< /Length ${encoder.encode(stream).byteLength} >>\nstream\n${stream}\nendstream`);
  });

  object(fontBoldId, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  if (usesSerif) {
    object(fontSerifId, "<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>");
    object(fontSerifBoldId, "<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>");
  }

  images.forEach((image, index) => {
    if (image.jpeg) {
      streamObject(
        imageIds[index],
        `/Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} ` +
          `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
        image.jpeg,
      );
      return;
    }
    const compressed = Uint8Array.from(deflateSync(Buffer.from(image.rgb)));
    streamObject(
      imageIds[index],
      `/Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`,
      compressed,
    );
  });

  const xrefOffset = length;
  const lastFontId = usesSerif ? fontSerifBoldId : fontBoldId;
  const maxId = imageIds.length > 0 ? imageIds[imageIds.length - 1] : lastFontId;
  const entries = ["0000000000 65535 f \n"];
  for (let id = 1; id <= maxId; id += 1) {
    const offset = offsets[id] ?? 0;
    entries.push(`${String(offset).padStart(10, "0")} 00000 n \n`);
  }
  push(`xref\n0 ${maxId + 1}\n${entries.join("")}`);
  push(`trailer\n<< /Size ${maxId + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const file = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    file.set(chunk, at);
    at += chunk.byteLength;
  }
  return file;
}

/**
 * Renders one form to a PDF.
 *
 * Everything printed comes from the template version, the chosen variant and
 * the stored values — never from the editor's own furniture. A draft is watermarked
 * in the footer rather than being refused, because a manager taking a printed
 * draft into a conversation is exactly how these forms get completed.
 */
export function renderFormPdf(
  document: FormDocument,
  variant: FormVariant | null,
  values: RenderValues,
  meta: RenderMeta,
): Uint8Array {
  const printed = {
    ...values,
    values: withDerivedFieldValues(document, variant?.key ?? null, values.values),
  };
  const sheet = new Sheet(layoutFor(document.style));

  /*
   * THE LOGO IS ANCHORED TO THE PAGE, NOT TO A BLOCK — which is exactly how the
   * Word source anchors it, and why it stays in the corner however the content
   * above it flows. It is resolved through the approved asset registry: a
   * version names a key, and a key that resolves to nothing prints no logo
   * rather than failing the download.
   */
  placeLogo(sheet, document.style);

  const fields = fieldsForVariant(document, variant?.key ?? null);
  const blocks = renderDocument(document, variant)
    .filter((block) => block.audience !== "screen")
    .map((block) => {
      if (block.kind !== "paragraph" && block.kind !== "note" && block.kind !== "acknowledgement") return block;
      return { ...block, text: mergeFieldText(block.text, variant, values.values, fields) };
    });
  blocks.forEach((block, index) => {
    /*
     * AN INSTRUCTION LIST STAYS WITH ITS HEADING. A section whose every block
     * is a paragraph — the Resignation/Exit Form's Steps to Finish Termination
     * — is a list somebody works down, and splitting it left the last step
     * alone at the top of a second page. The whole section is kept together
     * where it fits on a page; `keepWhole` lets anything taller flow as before.
     */
    if (block.kind === "section") {
      const following: FormBlock[] = [];
      for (const next of blocks.slice(index + 1)) {
        if (next.kind === "section") break;
        following.push(next);
      }
      if (following.length > 0 && following.every((next) => next.kind === "paragraph")) {
        const body = following.reduce(
          (total, next) =>
            total +
            (next.kind === "paragraph"
              ? wrapText(next.text, sheet.layout.contentWidth, SIZE.body, "regular").length * LEADING + 4
              : 0),
          0,
        );
        sheet.keepWhole(34 + 2 * LEADING + body);
      }
    }
    /*
     * A HEADING TRAVELS WITH A PARAGRAPH THAT CANNOT BE SPLIT. The heading
     * reserves room for two lines of what follows; an acknowledgement longer
     * than the rest of the page is then moved whole to the next one, which
     * left its heading alone at the foot of the previous page (the Demotion
     * Form's). So when the next block is kept whole, the heading reserves room
     * for all of it.
     */
    const next = blocks[index + 1];
    if (block.kind === "section" && (next?.kind === "acknowledgement" || next?.kind === "paragraph")) {
      const lines = wrapText(next.text, sheet.layout.contentWidth, SIZE.body, "regular").length;
      /*
       * AND AN ACKNOWLEDGEMENT TRAVELS WITH THE SIGNATURES UNDER IT. Found
       * when the Exit Form's Details section grew: the acknowledgement stayed
       * at the foot of page 1 and all three signature lines went to page 2,
       * so the employee would sign a page that does not say what they are
       * signing. Where the whole block fits on a page it is moved together;
       * `keepWhole` lets anything taller flow as before.
       */
      let signatures = 0;
      if (next.kind === "acknowledgement") {
        for (const after of blocks.slice(index + 2)) {
          if (after.kind !== "signature_row") break;
          signatures += sheet.layout.signatureLayout === "ruled" ? 50 : 31;
        }
      }
      sheet.keepWhole(34 + lines * LEADING + (signatures > 0 ? 4 + signatures : 0));
    }
    drawBlock(sheet, block, printed, variant);
  });

  drawFooter(sheet, meta);
  return pdfFrom(
    sheet.pages,
    sheet.images,
    sheet.layout.bodyFace === "serif" || sheet.layout.letterFooterFace === "serif",
  );
}

/** A letterhead or footer band, edge to edge, on every page. */
function placeEdgeBanner(sheet: Sheet, asset: ImageAsset, edge: "top" | "bottom"): void {
  const bytes = imageAssetBytes(asset);
  const gap = 14;
  const drawWidth = PAGE.width;
  const drawHeight = (asset.height / asset.width) * drawWidth;
  const y = edge === "top" ? PAGE.height - drawHeight : 0;
  if (asset.encoding === "jpeg") {
    if (edge === "top") {
      sheet.bannerClearance = drawHeight + gap;
      sheet.y = sheet.contentTop();
    } else {
      sheet.footerClearance = drawHeight + gap;
    }
    sheet.place({
      width: asset.width,
      height: asset.height,
      rgb: new Uint8Array(),
      jpeg: bytes,
      repeat: true,
      x: 0,
      y,
      drawWidth,
      drawHeight,
    });
    return;
  }
  let decoded;
  try {
    decoded = decodePng(bytes);
  } catch {
    return;
  }
  if (edge === "top") {
    sheet.bannerClearance = drawHeight + gap;
    sheet.y = sheet.contentTop();
  } else {
    sheet.footerClearance = drawHeight + gap;
  }
  sheet.place({
    width: decoded.width,
    height: decoded.height,
    rgb: decoded.rgb,
    repeat: true,
    x: 0,
    y,
    drawWidth,
    drawHeight,
  });
}

function placeLogo(sheet: Sheet, style: FormDocumentStyle | undefined): void {
  const logo = style?.logo;
  if (!logo) return;

  const asset = resolveImageAsset(logo.assetKey);
  if (!asset) return;

  if (logo.placement === "banner") {
    placeEdgeBanner(sheet, asset, "top");
    const footerKey = style?.footerBanner?.assetKey;
    const footer = footerKey ? resolveImageAsset(footerKey) : null;
    if (footer) placeEdgeBanner(sheet, footer, "bottom");
    return;
  }

  let decoded;
  try {
    decoded = decodePng(imageAssetBytes(asset));
  } catch {
    // A logo that will not decode must never cost a manager their document.
    return;
  }

  const drawWidth = logo.widthPt;
  const drawHeight = (decoded.height / decoded.width) * drawWidth;
  const { margin } = sheet.layout;

  sheet.place({
    width: decoded.width,
    height: decoded.height,
    rgb: decoded.rgb,
    // Top-right: hard against the top edge and inset from the right, matching
    // the anchor the source document uses.
    x: PAGE.width - margin.right * 0.45 - drawWidth,
    y: PAGE.height - drawHeight,
    drawWidth,
    drawHeight,
  });
}

/** A filename a manager can find again: form, employee, date. */
export function pdfFileName(meta: RenderMeta): string {
  const safe = (value: string) =>
    asciiOnly(value)
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
  return `${safe(meta.templateName)}-${safe(meta.employeeName)}-${safe(meta.formDate)}.pdf`;
}

/** Resolves a document title for a variant, for the download and the header. */
export function documentTitle(
  document: FormDocument,
  variant: FormVariant | null,
): string {
  const letterhead = document.blocks.find((block) => block.kind === "letterhead");
  if (letterhead && letterhead.kind === "letterhead") {
    return interpolate(letterhead.title, variant);
  }
  return "Form";
}
