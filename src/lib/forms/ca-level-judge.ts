/**
 * The judgement half of the Corrective Action level check (`ca-level-check.ts`): pure, so its rules are tested on their
 * own. HR, 9 Dec 2026: "they had one 2 months ago, so what they're submitting as a verbal really should be a written."
 *
 * THE STEPS: Coaching, then Verbal Warning, Written Warning, Final Written Warning (HR's spreadsheet records it). An
 * earlier Corrective Action counts when it is dated within the last 12 months up to this form's date
 * (`CA_LEVEL_LOOKBACK_MONTHS`); older ones and undated ones are listed, never counted. A Coaching is listed and never
 * raises the level. When this form's level is not above the latest counted step, it is flagged. Beyond a Written
 * Warning the next step "goes through leadership": the check never names a termination.
 */
export type StepLevel = "coaching" | "verbal" | "written" | "final" | "termination";

export const CA_LEVEL_LOOKBACK_MONTHS = 12;

export interface EarlierStep {
  /** YYYY-MM-DD, or null when the line has no date. */
  readonly date: string | null;
  readonly level: StepLevel;
  readonly source: "hr_sheet" | "on_file";
  readonly what: string | null;
  readonly location: string | null;
}

export interface CaLevelCheck {
  readonly employee: string;
  /** This form's level: a warning level, "other" (Termination or Demotion ticked), or null (none ticked yet). */
  readonly level: StepLevel | "other" | null;
  /** Every earlier step found, newest first, each with whether it counts (within the lookback, dated, not a Coaching). */
  readonly earlier: readonly (EarlierStep & { readonly counted: boolean; readonly dateText: string | null })[];
  /** The step this form should be, by the steps; null when nothing earlier counts. */
  readonly expected: string | null;
  /** Set when this form's level is not above the latest counted step: what HR should look at, in one or two sentences. */
  readonly flag: string | null;
  /** One line that always says what was checked and found, with or without a flag. */
  readonly summary: string;
  /** "not_used": a reader who may not see HR's tracking sheet (a manager): only the forms on file were checked. */
  readonly sheet: "read" | "failed" | "not_used";
  readonly onFile: "read" | "unavailable";
}

const RANK: Record<StepLevel, number> = { coaching: 0, verbal: 1, written: 2, final: 3, termination: 4 };
const LABEL: Record<StepLevel, string> = {
  coaching: "Coaching",
  verbal: "Verbal Warning",
  written: "Written Warning",
  final: "Final Written Warning",
  termination: "Termination",
};
const SOURCE: Record<EarlierStep["source"], string> = { hr_sheet: "HR's tracking sheet", on_file: "on file in the app" };
const LEADERSHIP = "a step beyond a Written Warning goes through leadership; HR decides";

function usDate(iso: string): string {
  return `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
}

/** The day `months` months before `iso` (YYYY-MM-DD). */
function monthsBefore(iso: string, months: number): string {
  const [year, month, day] = iso.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1 - months, day));
  return date.toISOString().slice(0, 10);
}

function stepText(step: EarlierStep & { dateText: string | null }): string {
  return `${LABEL[step.level]}${step.dateText ? ` on ${step.dateText}` : ""} (${SOURCE[step.source]})`;
}

export function judgeCaLevel(input: {
  employee: string;
  level: StepLevel | "other" | null;
  formDate: string;
  earlier: readonly EarlierStep[];
  sheet: "read" | "failed" | "not_used";
  onFile: "read" | "unavailable";
}): CaLevelCheck {
  const formDate = /^\d{4}-\d{2}-\d{2}$/.test(input.formDate) ? input.formDate : null;
  const from = formDate ? monthsBefore(formDate, CA_LEVEL_LOOKBACK_MONTHS) : null;
  /* The same step on the sheet and on file (same level, same day) is one step: the app's copy is kept. */
  const seen = new Set<string>();
  const unique = [...input.earlier]
    .sort((a, b) => Number(a.source === "hr_sheet") - Number(b.source === "hr_sheet"))
    .filter((step) => {
      if (!step.date) return true;
      const key = `${step.level}|${step.date}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  const earlier = unique
    .filter((step) => !(formDate && step.date && step.date > formDate))
    .map((step) => ({
      ...step,
      dateText: step.date ? usDate(step.date) : null,
      counted: step.level !== "coaching" && step.date !== null && from !== null && step.date >= from,
    }))
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));

  const counted = earlier.filter((step) => step.counted);
  const top = counted.reduce<(typeof counted)[number] | null>(
    (best, step) => (best === null || RANK[step.level] > RANK[best.level] ? step : best),
    null,
  );
  const sources = [
    ...(input.sheet === "not_used" ? [] : [input.sheet === "read" ? SOURCE.hr_sheet : "HR's tracking sheet (could not be read just now)"]),
    input.onFile === "read" ? "the forms on file" : "the forms on file (could not be read just now)",
  ].join(" and ");

  const who = input.employee;
  const thisLabel = input.level && input.level !== "other" ? LABEL[input.level] : null;
  if (top === null) {
    return {
      employee: who,
      level: input.level,
      earlier,
      expected: null,
      flag: null,
      summary: `Checked ${sources}: no earlier corrective action for ${who} in the last ${CA_LEVEL_LOOKBACK_MONTHS} months.`,
      sheet: input.sheet,
      onFile: input.onFile,
    };
  }

  const beyondWritten = RANK[top.level] >= RANK.written;
  const expected = beyondWritten ? null : LABEL.written;
  const had = `${who} had a ${stepText(top)}`;
  let flag: string | null = null;
  if (input.level !== null && input.level !== "other" && RANK[input.level] <= RANK[top.level]) {
    flag = beyondWritten
      ? `${had}. This form is a ${thisLabel}: ${LEADERSHIP}.`
      : `${had}. This form is a ${thisLabel}; by the steps it should be a ${LABEL.written}.`;
  }
  const next = beyondWritten ? `The next step is beyond a Written Warning: ${LEADERSHIP}.` : `The next step would be a ${LABEL.written}.`;
  return {
    employee: who,
    level: input.level,
    earlier,
    expected,
    flag,
    summary: flag ?? `Checked ${sources}: ${had}. ${input.level === null ? next : thisLabel ? `This form is a ${thisLabel}, above it.` : next}`,
    sheet: input.sheet,
    onFile: input.onFile,
  };
}
