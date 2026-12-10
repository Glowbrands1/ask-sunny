/**
 * ============================================================================
 * HR'S TRACKING SPREADSHEET, READ INTO ROWS THE AI CAN LOOK UP (HR, 9 Dec 2026)
 * ============================================================================
 *
 * HR's words (meeting of 9 Dec 2026): when a corrective action comes in as a verbal, "I look for that employee's name in
 * my spreadsheet to see, oh, did they have any other corrective actions? ... they had one 2 months ago, so what they're
 * submitting in Sunny as a verbal really should be a written." Pau: "are you able to send me that spreadsheet so that I
 * could upload that in Sunny and Bubbles so that they can reference to it". HR's spreadsheet holds the CAs, exits,
 * offers and transfers she tracked before they went through the app, with a line "everything below this line has been
 * going through Bubbles and Sunny".
 *
 * This file only READS a workbook into rows; `hr-tracking-import.ts` stores them in `hr_tracking_records` when HR
 * uploads the file on Form Monitoring, and `hr-tracking-read.ts` gives them to the AI. Nothing here is company content: which tabs and
 * which brand code belong to this app is `src/config/company/hr-tracking-sheet.ts`.
 *
 * HOW A TAB IS READ. Columns are found by their header, not their position (HR adds and moves columns): the header row
 * is the first of the top rows that names the employee. A tab with a Brand column keeps only this company's rows; a tab
 * without one is read only when this company's config names it. Reading stops at HR's "everything below …" line: those
 * forms are already in the app and would be counted twice. Every column this file does not name is kept as
 * "Header: value" in `details`, so nothing HR tracked (uploaded, signed, alarm termed) is lost.
 *
 * Kept free of `@/` imports and `server-only` so `scripts/check-hr-tracking-sheet.mts` can run it with plain Node.
 */

export type HrTrackingKind = "corrective_action" | "termination" | "offer" | "personnel_change";

export type HrTrackingLevel = "coaching" | "verbal" | "written" | "final" | "termination";

export interface HrTrackingRow {
  readonly kind: HrTrackingKind;
  readonly employeeName: string;
  /** Lower case, accents removed, single spaces: what a lookup matches on. */
  readonly employeeNameFolded: string;
  readonly location: string | null;
  /** YYYY-MM-DD: the day HR received it, else the last day worked. */
  readonly recordDate: string | null;
  /** YYYY-MM-DD: the day HR approved it, else its effective date. */
  readonly decidedDate: string | null;
  readonly level: HrTrackingLevel | null;
  /** What it was: the CA's text ("verbal - attendance"), or the document type ("offer ASM, …"). */
  readonly summary: string | null;
  readonly notes: string | null;
  /** Every other non-empty column, "Header: value; …". */
  readonly details: string | null;
  readonly sourceSheet: string;
  /** The row's number in the tab, 1-based as the spreadsheet shows it. */
  readonly sourceRow: number;
}

export interface HrTrackingCompany {
  /** The Brand column's value for this company, lower case ("stc", "bcs"). */
  readonly brand: string;
  /** Tabs with no Brand column that are this company's (its terminations tab). */
  readonly ownTabs: RegExp;
}

/** A spreadsheet cell's value as exceljs gives it (only what this file reads). */
export type CellValue = string | number | boolean | Date | null | undefined | { readonly [key: string]: unknown };

/** The rows of one tab: `cells[r][c]`, both 0-based, as `worksheetCells` gives them. */
export interface SheetCells {
  readonly name: string;
  readonly cells: readonly (readonly CellValue[])[];
}

/** Rows below a line saying this are in the app already (HR, 9 Dec 2026). */
const ALREADY_IN_APP = /everything below/i;

const HEADER_SEARCH_ROWS = 5;

const COLUMN = {
  name: /^(employee( first)?( name)?|f\.? ?name)$/i,
  lastName: /^(employee last name|l\.? ?name)$/i,
  brand: /^brand$/i,
  received: /^(date rec(eive)?'?d|rec'?d on|date received|email rec'?d)$/i,
  lastDay: /^(last day( worked)?|ldw)$/i,
  approved: /approved/i,
  effective: /^eff(ective)?\.? date$/i,
  location: /^location$/i,
  summary: /^(ca|doc type)$/i,
  notes: /^notes$/i,
} as const;

type ColumnKey = keyof typeof COLUMN;

/** The kind of record a tab tracks, from its name. Null: a tab this reader does not know. */
export function kindOfTab(name: string): HrTrackingKind | null {
  if (/\bterms?\b/i.test(name)) return "termination";
  if (/\bca'?s?\b|corrective/i.test(name)) return "corrective_action";
  if (/\boffer/i.test(name)) return "offer";
  if (/pip|promo|demo|transfer/i.test(name)) return "personnel_change";
  return null;
}

function text(value: CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return isoDay(value) ?? "";
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.richText)) return (record.richText as { text?: string }[]).map((part) => part.text ?? "").join("");
    if (typeof record.text === "string") return record.text;
    if ("result" in record) return text(record.result as CellValue);
    return "";
  }
  return String(value);
}

function clean(value: CellValue): string {
  return text(value).replace(/\s+/g, " ").trim();
}

function isoDay(value: Date): string | null {
  if (Number.isNaN(value.getTime())) return null;
  const year = value.getUTCFullYear();
  if (year < 2000 || year > 2100) return null;
  return value.toISOString().slice(0, 10);
}

/** A date cell, or a typed "12-8-26" / "7/30/2025 by me": the first date in it. Null when there is none. */
export function dayOf(value: CellValue): string | null {
  if (value instanceof Date) return isoDay(value);
  const raw = clean(value);
  const match = raw.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})\b/);
  if (!match) return null;
  const month = Number(match[1]);
  const day = Number(match[2]);
  const year = match[3]!.length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return isoDay(new Date(Date.UTC(year, month - 1, day)));
}

/** Lower case, accents removed, single spaces. */
export function foldEmployeeName(name: string): string {
  return name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z' -]+/g, " ").replace(/\s+/g, " ").trim();
}

/** "wren holloway" and "Wren holloway" read as "Wren Holloway"; a word HR typed with a capital ("McRae") keeps it. */
function displayName(name: string): string {
  return name
    .split(" ")
    .map((word) => (word === word.toLowerCase() ? word.replace(/(^|['-])([a-z])/g, (_all, before: string, letter: string) => before + letter.toUpperCase()) : word))
    .join(" ");
}

/** The level a CA's text names first ("COACHING not CA" is a coaching; "written due to severity" a written). */
export function levelOf(summary: string, kind: HrTrackingKind): HrTrackingLevel | null {
  if (kind === "termination") return "termination";
  if (kind !== "corrective_action") return null;
  const found: { level: HrTrackingLevel; at: number }[] = [];
  const look = (level: HrTrackingLevel, pattern: RegExp) => {
    const at = summary.search(pattern);
    if (at >= 0) found.push({ level, at });
  };
  look("final", /\bfinal\b/i);
  look("written", /\bwritten\b/i);
  look("verbal", /\bverbal\b/i);
  look("coaching", /\bcoaching\b/i);
  look("termination", /\bterm(inat\w*)?\b/i);
  found.sort((a, b) => a.at - b.at);
  return found[0]?.level ?? null;
}

function headerRow(cells: SheetCells["cells"]): number {
  for (let index = 0; index < Math.min(HEADER_SEARCH_ROWS, cells.length); index += 1) {
    if ((cells[index] ?? []).some((cell) => COLUMN.name.test(clean(cell)))) return index;
  }
  return -1;
}

function columnsOf(header: readonly CellValue[]): { mapped: Partial<Record<ColumnKey, number>>; other: { index: number; label: string }[] } {
  const mapped: Partial<Record<ColumnKey, number>> = {};
  const other: { index: number; label: string }[] = [];
  header.forEach((cell, index) => {
    const label = clean(cell);
    if (label === "") return;
    const key = (Object.keys(COLUMN) as ColumnKey[]).find((candidate) => mapped[candidate] === undefined && COLUMN[candidate].test(label));
    if (key) mapped[key] = index;
    else other.push({ index, label });
  });
  return { mapped, other };
}

/** One tab's rows for this company. A tab it does not know, or one that is not this company's, gives none. */
export function readTrackingTab(sheet: SheetCells, company: HrTrackingCompany): HrTrackingRow[] {
  const kind = kindOfTab(sheet.name);
  if (!kind) return [];
  const headerAt = headerRow(sheet.cells);
  if (headerAt < 0) return [];
  const { mapped, other } = columnsOf(sheet.cells[headerAt] ?? []);
  if (mapped.brand === undefined && !company.ownTabs.test(sheet.name)) return [];
  const at = (row: readonly CellValue[], key: ColumnKey): CellValue => (mapped[key] === undefined ? null : row[mapped[key]!]);
  const rows: HrTrackingRow[] = [];
  for (let index = headerAt + 1; index < sheet.cells.length; index += 1) {
    const row = sheet.cells[index] ?? [];
    if (row.some((cell) => ALREADY_IN_APP.test(clean(cell)))) break;
    if (mapped.brand !== undefined && clean(at(row, "brand")).toLowerCase() !== company.brand) continue;
    const name = [clean(at(row, "name")), clean(at(row, "lastName"))].filter(Boolean).join(" ");
    const folded = foldEmployeeName(name);
    if (folded === "" || COLUMN.name.test(name)) continue;
    const summary = clean(at(row, "summary")) || null;
    const details = other
      .map(({ index: column, label }) => {
        const value = row[column];
        const shown = value instanceof Date ? isoDay(value) : clean(value);
        return shown ? `${label}: ${shown}` : "";
      })
      .filter(Boolean)
      .join("; ");
    rows.push({
      kind,
      employeeName: displayName(name),
      employeeNameFolded: folded,
      location: clean(at(row, "location")) || null,
      /* A tab with neither (a store-closure list: signed notice, termed in the HR system) is dated by its first dated column. */
      recordDate: dayOf(at(row, "received")) ?? dayOf(at(row, "lastDay")) ?? other.map(({ index: column }) => dayOf(row[column])).find((day) => day !== null) ?? null,
      decidedDate: dayOf(at(row, "approved")) ?? dayOf(at(row, "effective")),
      level: levelOf(summary ?? "", kind),
      summary,
      notes: clean(at(row, "notes")) || null,
      details: details || null,
      sourceSheet: sheet.name,
      sourceRow: index + 1,
    });
  }
  return rows;
}

/** Every tab's rows for this company. */
export function readTrackingWorkbook(sheets: readonly SheetCells[], company: HrTrackingCompany): HrTrackingRow[] {
  return sheets.flatMap((sheet) => readTrackingTab(sheet, company));
}

/** An exceljs worksheet's cells as `SheetCells` (the structural type keeps exceljs out of this file's imports). */
export function worksheetCells(worksheet: {
  readonly name: string;
  readonly rowCount: number;
  getRow(index: number): { readonly cellCount: number; getCell(index: number): { readonly value: unknown } };
}): SheetCells {
  const cells: CellValue[][] = [];
  for (let r = 1; r <= worksheet.rowCount; r += 1) {
    const row = worksheet.getRow(r);
    const values: CellValue[] = [];
    for (let c = 1; c <= row.cellCount; c += 1) values.push(row.getCell(c).value as CellValue);
    cells.push(values);
  }
  return { name: worksheet.name, cells };
}
