import { detectTemplateIntent } from "./template-intent";
import { BRAND, field } from "./catalog";
import { datesInText, isIsoCalendarDate } from "./form-date-answer";
import {
  fieldsForVariant,
  type FormBlock,
  type FormDocument,
  type FormField,
} from "./document";
import {
  PAYROLL_AMOUNT_HELP,
  PAYROLL_AMOUNT_KEY,
  PAYROLL_AMOUNT_LABEL,
} from "./payroll-amount-field";
import {
  PAYROLL_DEDUCT_KEY,
  PAYROLL_DEDUCT_LABEL,
  PAYROLL_DEDUCT_OPTIONS,
} from "./payroll-deduct";
import { CA_ACTION_PLAN_CLOSING } from "./required-closing";
import {
  MONTH_NAMES,
  MSB_MONTH_YEAR_KEY,
  NO_MONTH_YEAR,
  firstMonthYear,
  monthYearComplete,
  monthYearFromManagerWords,
  monthYearOpening,
  monthYearQuestion,
  msbMonthYearAskedEnabled,
  readMonthYearOpening,
  type MsbMonthYear,
} from "./msb-month-year";

/**
 * ============================================================================
 * MSB CA — A SEPARATE FORM FROM THE CORRECTIVE ACTION
 * ============================================================================
 *
 * Sun Tan City, December 2026. An MSB corrective action (Must See Behaviors)
 * is its own template. The Corrective Action Form (`dpoa`) is unchanged.
 *
 * What differs from that form, and nothing else:
 *
 *   Policy Violated is always Standards of Conduct, and it is not editable.
 *   The form does not cite a policy manual, and it has no signed-manual date.
 *   Previous coaching lists coachings from the previous month, each with the
 *   date signed. At least two coachings are required. A coaching is one entry
 *   with its signed date, not every date written on the line.
 *   Prior MSB CAs from the last three months are a list: each row has what the
 *   CA was and the date it was signed, or "None in the last 3 months" is ticked.
 *   Metrics are a labeled section: Total Visits, then each metric's Final and
 *   Co. Avg side by side, with whether Final is below Co. Avg. Submission
 *   needs Final below Co. Avg on at least `MSB_CA_BELOW_AVERAGE_MINIMUM`
 *   metrics. Total Visits has no Co. Avg and is not one of them.
 *
 * THE ADJUSTABLE PARTS ARE THE CONSTANTS BELOW. The minimums, the metric
 * list, and `MSB_CA_EXTRA_METRICS` (Avg Club and CC %, from the metrics
 * header — delete that array's entries to drop them) are the only places
 * those rules are decided.
 */

export const MSB_CA_TEMPLATE_KEY = "msb-ca";

/** Printed on the form and written into the action plan. Not editable. */
export const MSB_CA_POLICY = "Standards of Conduct";

export const PRIOR_MONTH_COACHINGS_KEY = "prior_month_coachings";
export const PRIOR_MONTH_COACHINGS_MINIMUM = 2;

/** The repeatable list of prior MSB corrective actions. JSON rows: `{ detail, signed }`. */
export const PRIOR_MSB_CA_ROWS_KEY = "prior_msb_cas";
/** One box. Ticked means there was no MSB corrective action in the last 3 months. */
export const PRIOR_MSB_CA_NONE_KEY = "prior_msb_cas_none";
export const PRIOR_MSB_CA_NONE_OPTION = "none";
export const PRIOR_MSB_CA_NONE_LABEL = "None in the last 3 months";

export interface PriorMsbCaRow {
  detail: string;
  signed: string;
}

export function parsePriorMsbCaRows(raw: string | null | undefined): PriorMsbCaRow[] {
  const text = (raw ?? "").trim();
  if (text === "") return [];
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((row) => {
      if (!row || typeof row !== "object") return [];
      const record = row as { detail?: unknown; signed?: unknown };
      return [{
        detail: typeof record.detail === "string" ? record.detail : "",
        signed: typeof record.signed === "string" ? record.signed : "",
      }];
    });
  } catch {
    return [];
  }
}

export function serializePriorMsbCaRows(rows: readonly PriorMsbCaRow[]): string {
  const kept = rows
    .map((row) => ({ detail: row.detail.replace(/\s+/g, " ").trim(), signed: row.signed.trim() }))
    .filter((row) => row.detail !== "" || row.signed !== "");
  return kept.length === 0 ? "" : JSON.stringify(kept);
}

export function priorMsbCaNoneChecked(checked: readonly string[] | null | undefined): boolean {
  return (checked ?? []).includes(PRIOR_MSB_CA_NONE_OPTION);
}

function rowComplete(row: PriorMsbCaRow): boolean {
  return row.detail.trim() !== "" && /^\d{4}-\d{2}-\d{2}$/.test(row.signed.trim());
}

/** A row that has something in it but is missing the description or a real signed date. */
export function incompletePriorMsbCaRows(rows: readonly PriorMsbCaRow[]): PriorMsbCaRow[] {
  return rows.filter((row) => (row.detail.trim() !== "" || row.signed.trim() !== "") && !rowComplete(row));
}

export function completePriorMsbCaRows(rows: readonly PriorMsbCaRow[]): PriorMsbCaRow[] {
  return rows.filter(rowComplete);
}

/** The day an MSB CA dated `formDate` looks back to: three calendar months. */
export function priorMsbCaWindow(formDate: string): { start: string; end: string } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(formDate.trim());
  if (!match) return null;
  let year = Number(match[1]);
  let month = Number(match[2]) - 3;
  const day = Number(match[3]);
  while (month <= 0) {
    month += 12;
    year -= 1;
  }
  const dim = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const startDay = Math.min(day, dim);
  const start = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(startDay).padStart(2, "0")}`;
  return { start, end: match[0] };
}

export interface StoredMsbCa {
  readonly id: string;
  readonly employeeName: string;
  /** The date on the form, used as the date it was signed. */
  readonly formDate: string;
  readonly status: string;
  readonly hrApprovalState?: string | null;
  readonly warning?: string | null;
  readonly revisesInstanceId?: string | null;
}

const MSB_WARNING_LABEL: Record<string, string> = {
  verbal: "Verbal MSB CA",
  written: "Written MSB CA",
  termination: "Termination MSB CA",
  demotion: "Demotion MSB CA",
};

function personKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z]+/g, " ").trim();
}

/**
 * MSB CAs already stored for this employee in the three months before the
 * form, each with the date signed. A draft that was never sent is not one.
 * A revision still waiting on a form that was already signed is not a second one.
 */
export function priorMsbCasFromStored(
  rows: readonly StoredMsbCa[],
  input: { employeeName: string; formDate: string; excludeId?: string },
): PriorMsbCaRow[] {
  const who = personKey(input.employeeName);
  const window = priorMsbCaWindow(input.formDate);
  if (who === "" || !window) return [];
  const finalized = new Set(rows.filter((row) => row.status === "finalized").map((row) => row.id));
  const kept = rows.filter((row) => {
    if (row.id === input.excludeId) return false;
    if (personKey(row.employeeName) !== who) return false;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.formDate)) return false;
    if (row.formDate < window.start || row.formDate > window.end) return false;
    const sent = row.status === "draft" && (row.hrApprovalState === "pending" || row.hrApprovalState === "changes_requested");
    if (row.status !== "finalized" && !sent) return false;
    if (row.status !== "finalized" && row.revisesInstanceId && finalized.has(row.revisesInstanceId)) return false;
    return true;
  });
  kept.sort((a, b) => a.formDate.localeCompare(b.formDate) || a.id.localeCompare(b.id));
  return kept.map((row) => ({
    detail: (row.warning && MSB_WARNING_LABEL[row.warning]) || "MSB CA",
    signed: row.formDate,
  }));
}

/** Stored rows first, then a row the manager typed that is not already listed. */
export function mergePriorMsbCas(onFile: readonly PriorMsbCaRow[], typed: readonly PriorMsbCaRow[]): PriorMsbCaRow[] {
  const seen = new Set<string>();
  const merged: PriorMsbCaRow[] = [];
  for (const row of [...onFile, ...typed]) {
    if (!rowComplete(row)) continue;
    const key = `${row.signed}|${row.detail.replace(/\s+/g, " ").trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push({ detail: row.detail.replace(/\s+/g, " ").trim(), signed: row.signed });
  }
  return merged;
}

export const TOTAL_VISITS_KEY = "total_visits";

/**
 * How many metrics must have Final below Co. Avg. Total Visits is not a
 * metric here. Change this number to change the rule.
 */
export const MSB_CA_BELOW_AVERAGE_MINIMUM = 3;

/** The metrics named in the request, in that order. Each has Final and Co. Avg. */
export const MSB_CA_EMAIL_METRICS = [
  { key: "ppta", label: "PPTA" },
  { key: "lpsva", label: "LPSVA" },
  { key: "upta", label: "UPTA" },
  { key: "spa_pct", label: "Spa %" },
] as const;

/**
 * Also on the metrics header, after the ones named in the request.
 * Remove an entry to take that metric off the form and out of the
 * below-average count. Nothing else names these two.
 */
export const MSB_CA_EXTRA_METRICS = [
  { key: "avg_club", label: "Avg Club" },
  { key: "cc_pct", label: "CC %" },
] as const;

export const MSB_CA_METRICS = [...MSB_CA_EMAIL_METRICS, ...MSB_CA_EXTRA_METRICS] as const;

export type MsbMetric = (typeof MSB_CA_METRICS)[number];

export function metricFinalKey(key: string): string {
  return `${key}_final`;
}

export function metricAverageKey(key: string): string {
  return `${key}_co_avg`;
}

export function metricBelowKey(key: string): string {
  return `${key}_below`;
}

/** A number a manager typed: "12.5", "12.5%", "1,200", "$4.50". Anything else is not a number. */
export function metricNumber(raw: string | null | undefined): number | null {
  const text = (raw ?? "").trim().replace(/[$,%\s]/g, "").replace(/,/g, "");
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/** True when Final is strictly below Co. Avg. Equal is not below. Unreadable numbers are null. */
export function isBelowAverage(finalRaw: string | null | undefined, averageRaw: string | null | undefined): boolean | null {
  const final = metricNumber(finalRaw);
  const average = metricNumber(averageRaw);
  if (final === null || average === null) return null;
  return final < average;
}

/** What the below-average line prints. */
export function comparisonLabel(finalRaw: string | null | undefined, averageRaw: string | null | undefined): string {
  const below = isBelowAverage(finalRaw, averageRaw);
  if (below === null) return "—";
  return below ? "Yes" : "No";
}

/**
 * Stored values with every derived line filled: a fixed policy, and each
 * metric's below-average answer. Used by the screen and by the PDF, so both
 * show the same words whether or not a save has written them yet.
 */
export function withDerivedFieldValues(
  document: FormDocument,
  variantKey: string | null,
  values: Readonly<Record<string, string | null | undefined>>,
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (typeof value === "string") next[key] = value;
  }
  for (const field of fieldsForVariant(document, variantKey)) {
    if (field.fixedValue) next[field.key] = field.fixedValue;
    if (field.compares) {
      next[field.key] = comparisonLabel(next[field.compares.left], next[field.compares.right]);
    }
  }
  return next;
}

export interface MetricComparison {
  readonly key: string;
  readonly label: string;
  /** True, false, or null when Final or Co. Avg is not a number. */
  readonly below: boolean | null;
}

/** One row per metric that has Final and Co. Avg, in form order. */
export function metricComparisons(
  document: FormDocument,
  variantKey: string | null,
  values: Readonly<Record<string, string | null | undefined>>,
): MetricComparison[] {
  const rows: MetricComparison[] = [];
  for (const field of fieldsForVariant(document, variantKey)) {
    if (!field.compares || field.compares.relation !== "below") continue;
    const metric = MSB_CA_METRICS.find((entry) => metricBelowKey(entry.key) === field.key);
    rows.push({
      key: metric?.key ?? field.key,
      label: metric?.label ?? field.label,
      below: isBelowAverage(values[field.compares.left], values[field.compares.right]),
    });
  }
  return rows;
}

/** The calendar month before `iso` (`YYYY-MM-DD`), or null when it is not a date. */
export function previousCalendarMonth(iso: string | null | undefined): { year: number; month: number; label: string } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso ?? "").trim());
  if (!match) return null;
  let year = Number(match[1]);
  let month = Number(match[2]) - 1;
  if (month < 1) {
    month = 12;
    year -= 1;
  }
  if (month < 1 || month > 12 || !Number.isFinite(year)) return null;
  return { year, month, label: `${MONTH_NAMES[month - 1]} ${year}` };
}

function isoInMonth(iso: string, year: number, month: number): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return !!match && Number(match[1]) === year && Number(match[2]) === month;
}

/**
 * The month the metrics are about. A field labelled as the metrics month, when
 * the form has one and it is filled, is that month. Otherwise it is the
 * calendar month before the form's date (a form dated 2026-12-04 is November
 * 2026; a form dated in January is December of the previous year).
 */
export function msbMetricsMonthLabel(
  document: FormDocument,
  variantKey: string | null,
  values: Readonly<Record<string, string | null | undefined>>,
  formDate: string | null | undefined,
): string | null {
  const explicit = fieldsForVariant(document, variantKey).find(
    (entry) => entry.key === "metrics_month" || entry.key === "metric_month" || /metrics?\s+month/i.test(entry.label),
  );
  const given = explicit ? values[explicit.key] : undefined;
  if (typeof given === "string" && given.trim() !== "") return given.trim();
  return previousCalendarMonth(formDate ?? values.form_date ?? values.date)?.label ?? null;
}

/** "PPTA", "PPTA and LPSVA", "PPTA, LPSVA and Spa %". */
export function joinMetricLabels(labels: readonly string[]): string {
  const names = labels.map((label) => label.trim()).filter((label) => label !== "");
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * The Observed line HR asked for (Colene Schildt, 4 Dec 2026):
 * "Observed: For November 2026, Quinn Harlow was below the company average on PPTA, LPSVA and Spa %."
 * The name is the one the form already has for this employee. Null until the
 * month, the name and at least one metric below Co. Avg are all known.
 */
export function msbObservedSentence(monthLabel: string, employeeName: string, metricLabels: readonly string[]): string | null {
  const month = monthLabel.trim();
  const name = employeeName.trim().replace(/\s+/g, " ");
  const list = joinMetricLabels(metricLabels);
  if (month === "" || name === "" || list === "") return null;
  return `Observed: For ${month}, ${name} was below the company average on ${list}.`;
}

/**
 * MSB_MONTH_YEAR_ASKED_ENABLED (HR, 9 Dec 2026): "Observed: For the month of November and year 2026, Quinn Harlow was
 * below the company average on PPTA, LPSVA and Spa %.", with "___" for a month or year nobody has given. Null until the
 * name and at least one metric below Co. Avg are known.
 */
export function msbObservedMonthYearSentence(value: MsbMonthYear, employeeName: string, metricLabels: readonly string[]): string | null {
  const name = employeeName.trim().replace(/\s+/g, " ");
  const list = joinMetricLabels(metricLabels);
  if (name === "" || list === "") return null;
  return `Observed: ${monthYearOpening(value)}, ${name} was below the company average on ${list}.`;
}

/**
 * That sentence from the form's date, name and below-average flags. With `monthYear` (MSB_MONTH_YEAR_ASKED_ENABLED),
 * the month and year are those given, blanks included, and never the form's date.
 */
export function msbObservedSentenceFromValues(
  document: FormDocument,
  variantKey: string | null,
  values: Readonly<Record<string, string | null | undefined>>,
  formDate?: string | null,
  monthYear?: MsbMonthYear,
): string | null {
  const name = typeof values.employee_name === "string" ? values.employee_name : "";
  const labels = metricComparisons(document, variantKey, values)
    .filter((row) => row.below === true)
    .map((row) => row.label);
  if (monthYear) return msbObservedMonthYearSentence(monthYear, name, labels);
  const month = msbMetricsMonthLabel(document, variantKey, values, formDate);
  if (!month) return null;
  return msbObservedSentence(month, name, labels);
}

/** The month and year on an Observation's Observed line ("For the month of … and year …," or "For November 2026,"). */
export function monthYearOnObserved(observation: string | null | undefined): MsbMonthYear | null {
  return readMonthYearOpening(observedSectionBody(observation ?? ""))?.value ?? null;
}

/**
 * MSB_MONTH_YEAR_ASKED_ENABLED: the Observation with its Observed line opening "For the month of <M> and year <Y>,",
 * the month and year being `value` (blanks for what is not given). A month or year already written there (the AI's,
 * or the 4 Dec "For November 2026,") is replaced; the rest of the line, Expectation and Going Forward are kept.
 */
export function withMonthYearOnObserved(observation: string, value: MsbMonthYear): string {
  const body = observedSectionBody(observation);
  const rest = readMonthYearOpening(body)?.rest ?? body;
  const line = rest === "" ? `Observed: ${monthYearOpening(value)},` : `Observed: ${monthYearOpening(value)}, ${rest}`;
  return setObservedSection(observation, line);
}

const OBSERVED_HEADING = /^(?:Observed:|Expectation:|Going Forward:|Next step:)/i;

/** The text under Observed:, or the whole field when it has no section headings. */
export function observedSectionBody(observation: string): string {
  const text = observation.replace(/\r\n/g, "\n").trim();
  if (!/^Observed:/i.test(text)) {
    if (OBSERVED_HEADING.test(text)) return "";
    return text.replace(/^Observed:\s*/i, "").trim();
  }
  const headed = /^Observed:\s*([\s\S]*?)(?=\n(?:Expectation:|Going Forward:|Next step:)|\s*$)/i.exec(text);
  return (headed?.[1] ?? "").trim();
}

/**
 * Puts `sentence` in the Observed section and leaves Expectation and Going
 * Forward exactly as they were. A field with no headings is the Observed line.
 */
export function setObservedSection(observation: string, sentence: string): string {
  const text = observation.replace(/\r\n/g, "\n").trim();
  const line = sentence.startsWith("Observed:") ? sentence : `Observed: ${sentence}`;
  if (text === "") return line;
  const parts = text.split(/\n(?=Observed:|Expectation:|Going Forward:|Next step:)/i);
  if (parts.length === 1 && !OBSERVED_HEADING.test(text)) return line;
  let replaced = false;
  const next = parts.flatMap((part) => {
    const trimmed = part.trim();
    if (/^Observed:/i.test(trimmed)) {
      replaced = true;
      return [line];
    }
    if (/^(?:Expectation:|Going Forward:|Next step:)/i.test(trimmed)) return [trimmed];
    return [];
  });
  if (!replaced) next.unshift(line);
  return next.filter((part) => part !== "").join("\n\n");
}

/**
 * The fill form's update. Rewrites Observed from the date and the metrics
 * only while that section is still empty or still the sentence the previous
 * values would have written. A manager's own wording is left as they typed it.
 */
export function refreshMsbObserved<T extends { values: Record<string, string> }>(
  document: FormDocument,
  variantKey: string | null,
  previous: T,
  next: T,
  formDate?: string | null,
  options: { monthYearAsked?: boolean } = {},
): T {
  if (!isMsbCaDocument(document, variantKey)) return next;
  if ((previous.values.observation ?? "") !== (next.values.observation ?? "")) return next;
  /*
   * MSB_MONTH_YEAR_ASKED_ENABLED (the server tells the card): the month and year are the ones on the Observed line,
   * blanks included, never the form's date. Only the metrics part of the sentence follows the figures.
   */
  const asked = options.monthYearAsked === true ? (monthYearOnObserved(next.values.observation) ?? NO_MONTH_YEAR) : undefined;
  const before = msbObservedSentenceFromValues(document, variantKey, previous.values, formDate ?? previous.values.form_date, asked);
  const after = msbObservedSentenceFromValues(document, variantKey, next.values, formDate ?? next.values.form_date, asked);
  if (!after) return next;
  const fullBody = observedSectionBody(next.values.observation ?? "");
  // The opening alone ("For the month of ___ and year ___,") is still an empty Observed line.
  const body = asked && readMonthYearOpening(fullBody)?.rest === "" ? "" : fullBody;
  const previousBody = before ? observedSectionBody(before) : null;
  if (body !== "" && body !== previousBody) return next;
  if (body === previousBody && after === before) return next;
  return { ...next, values: { ...next.values, observation: setObservedSection(next.values.observation ?? "", after) } };
}

/**
 * An AI draft's default Observed line, from the form's date, its employee
 * name and the metrics on the draft or already stored. Expectation and Going
 * Forward are kept. With no month, name or below-average metric, the draft
 * is unchanged.
 */
export function withMsbObservedDraft(
  document: FormDocument,
  variantKey: string | null,
  values: Record<string, string>,
  context: {
    formDate?: string | null;
    employeeName?: string | null;
    stored?: Readonly<Record<string, string>>;
    /** MSB_MONTH_YEAR_ASKED_ENABLED: the month and year the manager gave (default: those on the stored Observed line). */
    monthYear?: MsbMonthYear;
    /** Defaults to MSB_MONTH_YEAR_ASKED_ENABLED. */
    monthYearAsked?: boolean;
  },
): Record<string, string> {
  if (!isMsbCaDocument(document, variantKey)) return values;
  const merged: Record<string, string> = { ...(context.stored ?? {}), ...values };
  if (context.employeeName && context.employeeName.trim() !== "") merged.employee_name = context.employeeName.trim();
  /*
   * MSB_MONTH_YEAR_ASKED_ENABLED (HR, 9 Dec 2026): never the month before the form's date, and never a month the AI
   * wrote: the manager's (given here, or already on the stored Observed line), else "___".
   */
  const asked = (context.monthYearAsked ?? msbMonthYearAskedEnabled())
    ? firstMonthYear(context.monthYear, monthYearOnObserved(context.stored?.observation))
    : undefined;
  const line = msbObservedSentenceFromValues(document, variantKey, merged, context.formDate ?? merged.form_date, asked);
  /*
   * The approved sentence replaces Observed only once the month, the name and
   * a metric below Co. Avg are known. Until then the account stays: wiping it
   * saved a blank Observation (replay nov4-mgr-4, "underperformance in the
   * month of October").
   */
  if (!line) {
    // Asked, and no sentence yet: the account stays, opening with the month and year (blanks until given).
    if (asked && typeof values.observation === "string" && values.observation.trim() !== "") {
      return { ...values, observation: withMonthYearOnObserved(values.observation, asked) };
    }
    return values;
  }
  return { ...values, observation: setObservedSection(values.observation ?? "", line) };
}

/**
 * A month and day with no year, read against the CA's month.
 *
 * "12/28" and "Jan 5" take the form's year, except a month later in the
 * calendar than the CA's month, which is the previous year. A December
 * coaching on a January 2027 CA is 2026. A year the manager typed is kept.
 */
export function msbDateIso(raw: string, formDate: string): string | null {
  const text = raw.trim();
  if (text === "") return null;
  const found = datesInText(text, formDate);
  const first = found[0];
  if (!first) return null;
  return yearlessDateForCa(first.iso, text.slice(first.index, first.end), formDate);
}

function yearlessDateForCa(iso: string, source: string, formDate: string): string {
  const typed = source.trim();
  const hasYear = /\d{4}/.test(typed) || /^\d{1,2}[/. -]\d{1,2}[/. -]\d{2,4}$/.test(typed);
  if (hasYear) return iso;
  const form = /^(\d{4})-(\d{2})-\d{2}$/.exec(formDate.trim());
  const month = Number(iso.slice(5, 7));
  if (!form || !Number.isFinite(month)) return iso;
  const formYear = Number(form[1]);
  const formMonth = Number(form[2]);
  const year = month > formMonth ? formYear - 1 : formYear;
  const next = `${String(year).padStart(4, "0")}-${iso.slice(5)}`;
  return isIsoCalendarDate(next) ? next : iso;
}

/** Every date in `text`, with a yearless month and day read against the CA's month. */
export function msbDatesInText(text: string, formDate: string): { iso: string; index: number; end: number }[] {
  return datesInText(text, formDate).map((found) => ({
    ...found,
    iso: yearlessDateForCa(found.iso, text.slice(found.index, found.end), formDate),
  }));
}

export interface PreviousMonthCoaching {
  /** The manager's words for this one coaching. */
  readonly text: string;
  /** The date it was signed, `YYYY-MM-DD`, in the month before the form. */
  readonly signed: string;
}

/**
 * Coachings in the month before the form, one per coaching.
 *
 * A line is one coaching. Two dates on that line (the day it happened, and
 * the day it was signed) are still one coaching: the date after "signed" is
 * the signed date, otherwise the last date on the line. A second "coaching"
 * or a second "signed" on the same line is another coaching.
 */
export function previousMonthCoachings(text: string, formDate: string): PreviousMonthCoaching[] {
  const previous = previousCalendarMonth(formDate);
  if (!previous) return [];
  const counted: PreviousMonthCoaching[] = [];
  for (const entry of coachingEntries(text)) {
    const signed = signedDateOf(entry, formDate);
    if (signed && isoInMonth(signed, previous.year, previous.month)) counted.push({ text: entry, signed });
  }
  return counted;
}

function coachingEntries(text: string): string[] {
  const lines = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const entries: string[] = [];
  for (const line of lines) {
    const signedParts = line.split(/(?=\bsigned\b)/i).map((part) => part.trim()).filter((part) => part !== "");
    const signedClauses = signedParts.filter((part) => /\bsigned\b/i.test(part));
    if (signedClauses.length > 1) {
      entries.push(...signedClauses);
      continue;
    }
    const coached = line
      .split(/(?=\bcoach(?:ing|ed|es)?\b)/i)
      .map((part) => part.trim())
      .filter((part) => /\bcoach/i.test(part));
    entries.push(...(coached.length > 1 ? coached : [line]));
  }
  return entries;
}

function signedDateOf(entry: string, formDate: string): string | null {
  const cue = /\bsigned\b/i.exec(entry);
  const window = cue ? entry.slice(cue.index) : entry;
  const dates = msbDatesInText(window, formDate);
  if (dates.length > 0) return (cue ? dates[0] : dates[dates.length - 1])!.iso;
  if (!cue) return null;
  const earlier = msbDatesInText(entry, formDate);
  return earlier.length > 0 ? earlier[earlier.length - 1]!.iso : null;
}

/** Signed dates of the coachings in the previous month, one per coaching. */
export function previousMonthCoachingDates(text: string, formDate: string): string[] {
  return previousMonthCoachings(text, formDate).map((coaching) => coaching.signed);
}

const MONTH_WORD =
  "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec";

/**
 * What the reply asks, in order, and only for what is still blank.
 * Coachings, then prior MSB CAs, then the scores. Null when nothing is blank.
 */
export function msbCaAskExactly(
  stillNeeded: readonly { key: string }[],
  formDate: string | null | undefined,
  monthYear: MsbMonthYear = NO_MONTH_YEAR,
): string | null {
  const needed = new Set(stillNeeded.map((row) => row.key));
  const questions: string[] = [];
  // MSB_MONTH_YEAR_ASKED_ENABLED: the timeframe of the measured performance comes first (HR, 9 Dec 2026).
  if (needed.has(MSB_MONTH_YEAR_KEY)) {
    const question = monthYearQuestion(monthYear);
    if (question) questions.push(question);
  }
  if (needed.has(PRIOR_MONTH_COACHINGS_KEY)) {
    const previous = previousCalendarMonth(formDate);
    const when = previous ? previous.label : "the previous month";
    questions.push(`At least 2 coachings from ${when}, each with the date it was signed.`);
  }
  if (needed.has(PRIOR_MSB_CA_ROWS_KEY)) {
    questions.push("Any MSB CAs for this employee in the last 3 months, with the date signed — or say none.");
  }
  const metrics = MSB_CA_METRICS.filter((metric) => needed.has(metricFinalKey(metric.key)));
  if (metrics.length > 0) {
    questions.push(`Final and company average for ${joinMetricLabels(metrics.map((metric) => metric.label))}.`);
  }
  if (questions.length === 0) return null;
  if (questions.length === 1) return questions[0]!;
  return questions.map((question, index) => `${index + 1}. ${question}`).join(" ");
}

/** Whether this document is the MSB CA (it carries the previous-month coaching list; no other form does). */
export function isMsbCaDocument(document: FormDocument, variantKey: string | null = null): boolean {
  return fieldsForVariant(document, variantKey).some((field) => field.key === PRIOR_MONTH_COACHINGS_KEY);
}

export interface MsbSubmissionRow {
  readonly fieldKey: string;
  readonly value: string | null;
  readonly checked?: readonly string[] | null;
}

export interface MsbSubmissionIssue {
  readonly fields: { key: string; label: string }[];
  readonly message: string;
}

/**
 * Why this MSB CA cannot be submitted yet, or null when the coaching list and
 * the below-average count both pass. Blank required fields are a separate
 * check. Pure.
 */
export function msbCaSubmissionIssue(
  document: FormDocument,
  variantKey: string | null,
  values: readonly MsbSubmissionRow[],
  formDate: string | null | undefined,
  options: { monthYearAsked?: boolean } = {},
): MsbSubmissionIssue | null {
  if (!isMsbCaDocument(document, variantKey)) return null;
  const text = new Map(values.map((row) => [row.fieldKey, row.value ?? ""]));
  const parts: string[] = [];
  const fields: { key: string; label: string }[] = [];

  /*
   * MSB_MONTH_YEAR_ASKED_ENABLED (HR, 9 Dec 2026): "So we know what the timeframe was for this measured performance."
   * The Observed line needs the month and the year. A form already written "For November 2026," has both.
   */
  if (options.monthYearAsked ?? msbMonthYearAskedEnabled()) {
    const given = monthYearOnObserved(text.get("observation"));
    if (!monthYearComplete(given)) {
      fields.push({ key: "observation", label: "Observation of Offense" });
      parts.push(`The Observed line needs the month and year of this measured performance: "${monthYearOpening(given ?? NO_MONTH_YEAR)}".`);
    }
  }

  const coaching = text.get(PRIOR_MONTH_COACHINGS_KEY) ?? "";
  const dated = previousMonthCoachingDates(coaching, formDate ?? "");
  if (dated.length < PRIOR_MONTH_COACHINGS_MINIMUM) {
    const previous = previousCalendarMonth(formDate);
    const when = previous ? `the previous month (${previous.label})` : "the previous month";
    fields.push({
      key: PRIOR_MONTH_COACHINGS_KEY,
      label: "Coachings given in the previous month, each with the date signed",
    });
    parts.push(
      `At least ${PRIOR_MONTH_COACHINGS_MINIMUM} coachings from ${when} are required, each with the date signed. This form has ${dated.length}.`,
    );
  }

  const hasPriorSection = fieldsForVariant(document, variantKey).some((field) => field.key === PRIOR_MSB_CA_ROWS_KEY);
  if (hasPriorSection) {
    const none = priorMsbCaNoneChecked(values.find((row) => row.fieldKey === PRIOR_MSB_CA_NONE_KEY)?.checked);
    const priorRows = parsePriorMsbCaRows(text.get(PRIOR_MSB_CA_ROWS_KEY));
    const incomplete = incompletePriorMsbCaRows(priorRows);
    if (!none && incomplete.length > 0) {
      fields.push({ key: PRIOR_MSB_CA_ROWS_KEY, label: "Prior MSB CAs (last 3 months)" });
      parts.push("Each prior MSB CA needs what it was and the date it was signed.");
    } else if (!none && completePriorMsbCaRows(priorRows).length < 1) {
      fields.push({ key: PRIOR_MSB_CA_ROWS_KEY, label: "Prior MSB CAs (last 3 months)" });
      parts.push(
        `Prior MSB CAs (last 3 months) is required. List each one with the date signed, or check "${PRIOR_MSB_CA_NONE_LABEL}".`,
      );
    }
  }

  const comparisons = metricComparisons(document, variantKey, Object.fromEntries(text));
  const below = comparisons.filter((row) => row.below === true);
  if (below.length < MSB_CA_BELOW_AVERAGE_MINIMUM) {
    const unread = comparisons.filter((row) => row.below === null).map((row) => row.label);
    const notBelow = comparisons.filter((row) => row.below === false).map((row) => row.label);
    const belowNames = below.map((row) => row.label);
    fields.push({ key: metricFinalKey(comparisons[0]?.key ?? "ppta"), label: "Metrics" });
    parts.push(
      [
        `An MSB CA needs Final below Co. Avg on at least ${MSB_CA_BELOW_AVERAGE_MINIMUM} metrics. This form has ${below.length}${belowNames.length > 0 ? `: ${belowNames.join(", ")}` : ""}.`,
        notBelow.length > 0 ? `Not below: ${notBelow.join(", ")}.` : "",
        unread.length > 0 ? `Not counted (Final and Co. Avg need to be numbers): ${unread.join(", ")}.` : "",
        "Total Visits is not one of the metrics.",
      ]
        .filter((line) => line !== "")
        .join(" "),
    );
  }

  if (parts.length === 0) return null;
  return { fields, message: parts.join(" ") };
}

const MANUAL_CITATION = /\bpolicy\s+manual\b|\bjba\s+policy\b|\bemployment\s+policy\s+manual\b/i;

/** Drop sentences that cite a policy manual. The MSB CA does not carry one. */
export function withoutPolicyManualCitation(value: string): string {
  const kept = value
    .split(/\n+/)
    .map((paragraph) =>
      paragraph
        .split(/(?<=[.!?])\s+/)
        .filter((sentence) => !MANUAL_CITATION.test(sentence))
        .join(" ")
        .trim(),
    )
    .filter((paragraph) => paragraph !== "");
  return kept.join("\n\n");
}

/** AI draft text for this form, with policy-manual citations removed. Other forms are unchanged. */
export function scrubMsbCaDraft(
  document: FormDocument,
  variantKey: string | null,
  values: Record<string, string>,
): Record<string, string> {
  if (!isMsbCaDocument(document, variantKey)) return values;
  const next = { ...values };
  for (const [key, value] of Object.entries(next)) {
    if (MANUAL_CITATION.test(value)) next[key] = withoutPolicyManualCitation(value);
  }
  return next;
}

function employeeInformation(): FormBlock[] {
  return [
    { kind: "section", label: "Employee Information" },
    {
      kind: "field_row",
      fields: [
        field("employee_name", "Employee Name", "system"),
        field("form_date", "Date", "system", "date"),
      ],
    },
    {
      kind: "field_row",
      fields: [
        field("job_title", "Job Title", "system"),
        field("location", "Location", "system"),
      ],
    },
  ];
}

function metricPair(metric: MsbMetric): FormBlock[] {
  const finalKey = metricFinalKey(metric.key);
  const averageKey = metricAverageKey(metric.key);
  return [
    {
      kind: "field_row",
      fields: [
        field(finalKey, `${metric.label} — Final`, "manager"),
        field(averageKey, `${metric.label} — Co. Avg`, "manager"),
      ],
    },
    {
      kind: "field",
      field: field(metricBelowKey(metric.key), `${metric.label} — below company average`, "system", "text", {
        compares: { left: finalKey, right: averageKey, relation: "below" },
        help: "Yes when Final is lower than Co. Avg. Equal is not below. Filled from the two figures; not edited.",
      }),
    },
  ];
}

/**
 * The MSB CA document. Same sections as the Corrective Action Form except the
 * ones this file's header names.
 */
export function msbCaDocument(): FormDocument {
  return {
    paper: "letter",
    blocks: [
      { kind: "letterhead", brand: BRAND, title: "MSB CA" },
      ...employeeInformation(),

      { kind: "section", label: "Type of Warning" },
      {
        kind: "checkbox_group",
        key: "warning_type",
        options: [
          { key: "verbal", label: "Verbal Warning" },
          { key: "written", label: "Written Warning" },
          { key: "termination", label: "Termination" },
          { key: "demotion", label: "Demotion" },
        ],
        responsibility: "ai",
        columns: 2,
      },

      { kind: "section", label: "Previous coaching" },
      {
        kind: "note",
        text: `List at least ${PRIOR_MONTH_COACHINGS_MINIMUM} coachings from the previous month (the month before this form's date). Each one needs the date it was signed.`,
      },
      {
        kind: "field",
        field: field(
          PRIOR_MONTH_COACHINGS_KEY,
          "Coachings given in the previous month, each with the date signed",
          "manager",
          "long_text",
          {
            required: true,
            minLines: 4,
            help: "One coaching per line, with the date signed. At least two, and each date must fall in the previous month. Example: Coaching — signed 11/03/2026",
          },
        ),
      },
      { kind: "section", label: "Prior MSB CAs (last 3 months)" },
      {
        kind: "note",
        text: "List each MSB corrective action from the last 3 months. Each row needs what it was and the date it was signed. If there were none, tick None.",
      },
      {
        kind: "checkbox_group",
        key: PRIOR_MSB_CA_NONE_KEY,
        options: [{ key: PRIOR_MSB_CA_NONE_OPTION, label: PRIOR_MSB_CA_NONE_LABEL }],
        responsibility: "manager",
        columns: 2,
      },
      {
        kind: "field",
        field: field(PRIOR_MSB_CA_ROWS_KEY, "Prior MSB CAs", "manager", "long_text", {
          entryList: {
            columns: [
              { key: "detail", label: "CA date / description", input: "text" },
              { key: "signed", label: "Date signed", input: "date" },
            ],
          },
          help: "Add a row for each MSB corrective action in the last 3 months. Leave the list empty only when None is ticked.",
        }),
      },

      { kind: "section", label: "Details" },
      {
        kind: "field",
        field: field("observation", "Observation of Offense", "ai", "long_text", {
          help:
            'Observed: For <the month before this form\'s date>, <the employee\'s name> was below the company average on <the metrics whose Final is below Co. Avg>. ' +
            "A form dated in December says November of that year; a form dated in January says December of the previous year. " +
            "The metrics are joined with a comma and \"and\" before the last. The manager can edit that line. " +
            'Then "Expectation:" and "Going Forward:" as on the other corrective forms.',
          narrative: "observed_expectation",
        }),
      },
      {
        kind: "field",
        field: field("policy_violated", "Policy Violated", "system", "text", {
          fixedValue: MSB_CA_POLICY,
          help: "Always Standards of Conduct on this form.",
        }),
      },
      {
        kind: "field",
        field: field("action_plan", "Action Plan", "ai", "long_text", {
          help:
            "Management will review the Standards of Conduct with the employee, then the form's closing sentence — with the payroll deduction between them when payroll deduct is Yes. Written from the form.",
          narrative: "plan_of_action",
          requiredClosing: CA_ACTION_PLAN_CLOSING,
        }),
      },
      {
        kind: "checkbox_group",
        key: PAYROLL_DEDUCT_KEY,
        label: PAYROLL_DEDUCT_LABEL,
        options: PAYROLL_DEDUCT_OPTIONS.map((option) => ({ ...option })),
        responsibility: "manager",
        columns: 2,
        single: true,
      },
      {
        kind: "field",
        field: field(PAYROLL_AMOUNT_KEY, PAYROLL_AMOUNT_LABEL, "manager", "text", {
          help: PAYROLL_AMOUNT_HELP,
        }),
      },

      { kind: "section", label: "Metrics" },
      {
        kind: "note",
        text: `An MSB corrective action is issued when Final is below Co. Avg on at least ${MSB_CA_BELOW_AVERAGE_MINIMUM} of these metrics. Total Visits is recorded and is not one of them.`,
      },
      {
        kind: "field",
        field: field(TOTAL_VISITS_KEY, "Total Visits for Month", "manager"),
      },
      ...MSB_CA_METRICS.flatMap((metric) => metricPair(metric)),

      { kind: "section", label: "Acknowledgement of Receipt of Warning" },
      {
        kind: "acknowledgement",
        text: "Employee and supervisor discussed the warning and plan for improvement. Further violations may result in additional action.",
      },
      { kind: "signature_row", label: "Employee Signature", dateLabel: "Date" },
      { kind: "signature_row", label: "Supervisor Signature", dateLabel: "Date" },
    ],
  };
}

/** The fixed policy field, when this document has one. */
export function fixedPolicyValue(fields: readonly FormField[]): string | null {
  return fields.find((field) => field.key === "policy_violated")?.fixedValue ?? null;
}

/**
 * The template the manager's own words name, ahead of the model's guess.
 * "Write an MSB CA for …" is this form. "Create a CA" stays the Corrective Action Form.
 */
export function templateKeyForRequest(question: string, modelKey: string): string {
  const spoken = detectTemplateIntent(question);
  if (spoken.kind === "explicit" && spoken.templateKey === MSB_CA_TEMPLATE_KEY) return MSB_CA_TEMPLATE_KEY;
  const genericCa =
    (spoken.kind === "explicit" && spoken.templateKey === "dpoa") ||
    (spoken.kind === "corrective_action" && spoken.requestedCreation);
  if (genericCa && modelKey === MSB_CA_TEMPLATE_KEY) return "dpoa";
  return modelKey;
}

export interface MsbScoreRow {
  readonly label: string;
  readonly named: boolean;
  readonly final: string | null;
  readonly average: string | null;
}

export interface MsbCaFromRequest {
  readonly values: Record<string, string>;
  readonly checked: Record<string, string[]>;
  /** Sections and score rows the template still needs the manager to give. */
  readonly stillNeeded: { key: string; label: string }[];
  readonly scores: MsbScoreRow[];
  /** The one question to ask, in order, or null when nothing is still blank. */
  readonly askExactly: string | null;
  /** MSB_MONTH_YEAR_ASKED_ENABLED: the month and year in the manager's words (null each until said). Absent when off. */
  readonly monthYear?: MsbMonthYear;
}

function toSignedIso(raw: string, formDate: string | null | undefined): string | null {
  const anchor = formDate && /^\d{4}-\d{2}-\d{2}$/.test(formDate) ? formDate : null;
  if (!anchor) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    const us = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(raw);
    if (!us) return null;
    const year = us[3]!.length === 2 ? `20${us[3]}` : us[3]!;
    const iso = `${year}-${us[1]!.padStart(2, "0")}-${us[2]!.padStart(2, "0")}`;
    return isIsoCalendarDate(iso) ? iso : null;
  }
  return msbDateIso(raw, anchor);
}

function escapedLabel(label: string): string {
  return label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function metricNamed(text: string, label: string): boolean {
  const word = label.replace(/\s*%$/, "").trim();
  return new RegExp(`\\b${escapedLabel(word)}\\b`, "i").test(text);
}

function numbersBeside(text: string, label: string): { final: string | null; average: string | null } {
  const word = label.replace(/\s*%$/, "").trim();
  const number = "(\\d+(?:\\.\\d+)?%?)";
  const finalPattern = new RegExp(`(?:final|was|of|:)\\s*${number}|\\b${number}\\s*(?:final|/)`, "i");
  const averagePattern = new RegExp(`(?:co\\.?\\s*avg(?:erage)?|company\\s+average|avg)\\s*[:=]?\\s*${number}|/\\s*${number}`, "i");
  let final: string | null = null;
  let average: string | null = null;
  for (const match of text.matchAll(new RegExp(`\\b${escapedLabel(word)}\\b[^\\n]{0,90}`, "gi"))) {
    const window = match[0];
    const foundFinal = finalPattern.exec(window);
    const foundAverage = averagePattern.exec(window);
    if (foundFinal) final = foundFinal[1] ?? foundFinal[2] ?? null;
    if (foundAverage) average = foundAverage[1] ?? foundAverage[2] ?? null;
  }
  return { final, average };
}

/**
 * What this MSB CA's own fields can take from the manager's words.
 * Field keys and labels come from the document. Numbers are written only when
 * the manager wrote them beside that metric. Anything else stays for them to give.
 */
function nameAfterFor(text: string): string | null {
  const match = /\bfor\s+([A-Z][\p{L}'’.-]+(?:\s+[A-Z][\p{L}'’.-]+){0,3})/u.exec(text);
  return match?.[1]?.trim() ?? null;
}

const SIGNED_DATE = new RegExp(
  String.raw`([^.\n]{0,80}?)\bsigned\s+(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|(?:${MONTH_WORD})\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?)`,
  "gi",
);

export function readMsbCaFromManagerWords(
  document: FormDocument,
  text: string,
  formDate?: string | null,
  employeeName?: string | null,
  priorOnFile: readonly PriorMsbCaRow[] = [],
  options: { monthYearAsked?: boolean } = {},
): MsbCaFromRequest {
  const fields = fieldsForVariant(document, null);
  const values: Record<string, string> = {};
  const checked: Record<string, string[]> = {};
  const stillNeeded: { key: string; label: string }[] = [];

  // MSB_MONTH_YEAR_ASKED_ENABLED: the month and year are the manager's to give, and asked first while blank.
  const monthYear = (options.monthYearAsked ?? msbMonthYearAskedEnabled()) ? monthYearFromManagerWords(text) : undefined;
  if (monthYear && !monthYearComplete(monthYear)) {
    stillNeeded.push({ key: MSB_MONTH_YEAR_KEY, label: "Month and year of the measured performance" });
  }

  const coaching = fields.find((field) => field.key === PRIOR_MONTH_COACHINGS_KEY);
  if (coaching) {
    const coachingText = text
      .split(/\n+/)
      .filter((line) => /\bcoach/i.test(line))
      .join("\n");
    const found = formDate ? previousMonthCoachings(coachingText, formDate) : [];
    if (found.length >= PRIOR_MONTH_COACHINGS_MINIMUM) values[coaching.key] = found.map((entry) => entry.text).join("\n");
    else stillNeeded.push({ key: coaching.key, label: coaching.label });
  }

  const prior = fields.find((field) => field.key === PRIOR_MSB_CA_ROWS_KEY);
  if (prior) {
    const saidNone = /\b(?:no|none)\b[^.\n]{0,40}\b(?:last\s+3\s+months|prior\s+msb|msb\s+c\.?a\.?s?)\b/i.test(text) || /\bnone in the last 3 months\b/i.test(text);
    const typed = [...text.matchAll(SIGNED_DATE)]
      .map((match) => ({
        detail: (match[1] ?? "").replace(/\s+/g, " ").trim(),
        signed: toSignedIso(match[2] ?? "", formDate) ?? "",
      }))
      .filter((entry) => entry.signed !== "" && /\bmsb\b/i.test(entry.detail));
    const onFile = priorOnFile.filter((row) => row.detail.trim() !== "" && row.signed.trim() !== "");
    if (onFile.length === 0 && typed.length === 0 && saidNone) {
      checked[PRIOR_MSB_CA_NONE_KEY] = [PRIOR_MSB_CA_NONE_OPTION];
    } else if (onFile.length > 0 || typed.length > 0) {
      values[prior.key] = serializePriorMsbCaRows(mergePriorMsbCas(onFile, typed));
    } else {
      stillNeeded.push({ key: prior.key, label: "Prior MSB CAs (last 3 months)" });
    }
  }

  const scores: MsbScoreRow[] = MSB_CA_METRICS.filter((metric) => fields.some((field) => field.key === metricFinalKey(metric.key))).map((metric) => {
    const named = metricNamed(text, metric.label);
    const numbers = named ? numbersBeside(text, metric.label) : { final: null, average: null };
    if (numbers.final) values[metricFinalKey(metric.key)] = numbers.final;
    if (numbers.average) values[metricAverageKey(metric.key)] = numbers.average;
    if (!numbers.final || !numbers.average) {
      stillNeeded.push({ key: metricFinalKey(metric.key), label: `${metric.label} — Final and Co. Avg` });
    }
    return { label: metric.label, named, final: numbers.final, average: numbers.average };
  });

  const name = (employeeName ?? nameAfterFor(text) ?? "").trim();
  const drafted = withMsbObservedDraft(
    document,
    null,
    { ...values, ...(name ? { employee_name: name } : {}) },
    { formDate, employeeName: name, monthYearAsked: monthYear !== undefined, ...(monthYear ? { monthYear } : {}) },
  );
  if (drafted.observation && drafted.observation !== values.observation) values.observation = drafted.observation;

  return {
    values,
    checked,
    stillNeeded,
    scores,
    askExactly: msbCaAskExactly(stillNeeded, formDate, monthYear),
    ...(monthYear ? { monthYear } : {}),
  };
}
