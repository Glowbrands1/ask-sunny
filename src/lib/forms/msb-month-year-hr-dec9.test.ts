import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  msbCaDocument,
  msbCaSubmissionIssue,
  readMsbCaFromManagerWords,
  refreshMsbObserved,
  withMsbObservedDraft,
} from "./msb-ca";

/**
 * ============================================================================
 * MSB CA: "FOR THE MONTH OF ___ AND YEAR ___" (HR, 9 Dec 2026; CLAUDE.md §2)
 * ============================================================================
 *
 * HR, word for word, in the 9 Dec 2026 meeting "Bubbles and Sunny form updates" (after the 4 Dec ruling that the
 * Observed line names the month before the form's date):
 *
 *   "And then the only other thing on the must-see behavior, when they describe the offense, They always need to put in
 *   for the month of blank and the year. So we know what What the timeframe was for this measured performance. So
 *   Instead of relying on our team to always fill it in, if the template for the must-see behavior CA would always start
 *   with Like a blank. You know, for the month of blank and year blank. Does that make sense?"
 *
 * Owner's answer: "I'll add that in the form and send you a screenshot before I make it live." So the change is behind
 * MSB_MONTH_YEAR_ASKED_ENABLED (default off) until HR has seen it.
 *
 * Off, every case below reads "For November 2026," (the month before a 4 Dec form): the month is worked out, not given.
 * The employee is invented.
 */

const HR_WORDS =
  "the template for the must-see behavior CA would always start with Like a blank. You know, for the month of blank and year blank.";
const FLAG = "MSB_MONTH_YEAR_ASKED_ENABLED";
const FORM_DATE = "2026-12-04";
const NAME = "Quinn Harlow";
const SCORES = "PPTA final 8 co avg 12. LPSVA final 7 co avg 11. UPTA final 9 co avg 14. Spa final 6% company average 14%.";
const BELOW = {
  employee_name: NAME,
  form_date: FORM_DATE,
  ppta_final: "8",
  ppta_co_avg: "12",
  lpsva_final: "7",
  lpsva_co_avg: "11",
  upta_final: "9",
  upta_co_avg: "14",
  spa_pct_final: "6",
  spa_pct_co_avg: "14",
};

function valuesOf(entries: Record<string, string>) {
  return Object.entries(entries).map(([fieldKey, value]) => ({ fieldKey, value }));
}

const READY: Record<string, string> = {
  ...BELOW,
  total_visits: "146",
  prior_month_coachings: "Coaching — signed 11/03/2026\nCoaching — signed 11/18/2026",
  action_plan: "Management will review the Standards of Conduct with Quinn.",
};
const NONE_PRIOR = [{ fieldKey: "prior_msb_cas_none", value: null, checked: ["none"] }];

describe(`HR, 9 Dec 2026: "${HR_WORDS}"`, () => {
  beforeEach(() => vi.stubEnv(FLAG, "1"));
  afterEach(() => vi.unstubAllEnvs());

  it("the Observed line starts with the blanks, never the month before the form's date", () => {
    const read = readMsbCaFromManagerWords(msbCaDocument(), `MSB CA for ${NAME}\n${SCORES}`, FORM_DATE, NAME);
    expect(read.values.observation).toBe(
      `Observed: For the month of ___ and year ___, ${NAME} was below the company average on PPTA, LPSVA, UPTA and Spa %.`,
    );
    expect(read.values.observation).not.toMatch(/November/);
  });

  it("the chat asks for the month and year first, so the team does not have to remember to fill it in", () => {
    const read = readMsbCaFromManagerWords(msbCaDocument(), `MSB CA for ${NAME}`, FORM_DATE, NAME);
    expect(read.askExactly).toMatch(/^1\. The month and year these scores are for \(for the month of ___ and year ___\)\. 2\. At least 2 coachings/);
    expect(read.stillNeeded[0]?.key).toBe("msb_month_year");
  });

  it("the month and year the manager says go in the blanks, and are no longer asked", () => {
    const said = `MSB CA for ${NAME} for underperformance in the month of October 2026\n${SCORES}`;
    const read = readMsbCaFromManagerWords(msbCaDocument(), said, FORM_DATE, NAME);
    expect(read.values.observation).toMatch(/^Observed: For the month of October and year 2026, Quinn Harlow was below/);
    expect(read.askExactly ?? "").not.toMatch(/month and year|The year for/);
  });

  it("a month with no year fills the month and asks only for the year", () => {
    const read = readMsbCaFromManagerWords(msbCaDocument(), `MSB CA for ${NAME} for underperformance in the month of October`, FORM_DATE, NAME);
    expect(read.askExactly).toMatch(/^1\. The year for October \(for the month of October and year ___\)\./);
  });

  it("an answer on its own (\"November 2026\") fills both", () => {
    const read = readMsbCaFromManagerWords(msbCaDocument(), `MSB CA for ${NAME}\n${SCORES}\nNovember 2026`, FORM_DATE, NAME);
    expect(read.values.observation).toMatch(/^Observed: For the month of November and year 2026, /);
  });

  it("a coaching's signed date is not the measured month, and a person named June is not a month", () => {
    const said = `MSB CA for June Harlow\nCoaching signed November 3, 2026\nCoaching signed 11/18/2026\n${SCORES}`;
    const read = readMsbCaFromManagerWords(msbCaDocument(), said, FORM_DATE, "June Harlow");
    expect(read.values.observation).toMatch(/^Observed: For the month of ___ and year ___, June Harlow/);
  });

  it("the AI draft never fills the month: what it wrote is replaced by the blanks, Expectation and Going Forward kept", () => {
    const drafted = withMsbObservedDraft(
      msbCaDocument(),
      null,
      { observation: "Observed: For November 2026, Quinn was below average.\n\nExpectation: Meet the company average.\n\nGoing Forward: Follow the Must See Behaviors." },
      { formDate: FORM_DATE, employeeName: NAME, stored: BELOW },
    );
    expect(drafted.observation).toBe(
      [
        `Observed: For the month of ___ and year ___, ${NAME} was below the company average on PPTA, LPSVA, UPTA and Spa %.`,
        "Expectation: Meet the company average.",
        "Going Forward: Follow the Must See Behaviors.",
      ].join("\n\n"),
    );
  });

  it("the month and year the manager typed on the form stay when the AI drafts again", () => {
    const stored = { ...BELOW, observation: `Observed: For the month of November and year 2026, ${NAME} was below the company average on PPTA.` };
    const drafted = withMsbObservedDraft(msbCaDocument(), null, { observation: "Observed: For October 2026, Quinn was below." }, {
      formDate: FORM_DATE,
      employeeName: NAME,
      stored,
    });
    expect(drafted.observation).toMatch(/^Observed: For the month of November and year 2026, Quinn Harlow was below the company average on PPTA, LPSVA, UPTA and Spa %\.$/);
  });

  it("typing the scores on the form keeps the blanks (and a month the manager filled in)", () => {
    const document = msbCaDocument();
    const blankLine = { values: { ...BELOW, observation: "Observed: For the month of ___ and year ___," } };
    const typed = refreshMsbObserved(document, null, blankLine, { values: { ...blankLine.values, upta_final: "20" } }, null, { monthYearAsked: true });
    expect(typed.values.observation).toBe(`Observed: For the month of ___ and year ___, ${NAME} was below the company average on PPTA, LPSVA and Spa %.`);

    const filled = { values: { ...BELOW, observation: `Observed: For the month of November and year 2026, ${NAME} was below the company average on PPTA, LPSVA, UPTA and Spa %.` } };
    const again = refreshMsbObserved(document, null, filled, { values: { ...filled.values, upta_final: "20" } }, null, { monthYearAsked: true });
    expect(again.values.observation).toBe(`Observed: For the month of November and year 2026, ${NAME} was below the company average on PPTA, LPSVA and Spa %.`);
  });

  it("Finalize is refused while the month or the year is blank, and allowed once both are given", () => {
    const document = msbCaDocument();
    const blank = msbCaSubmissionIssue(document, null, [...valuesOf({ ...READY, observation: `Observed: For the month of ___ and year ___, ${NAME} was below.` }), ...NONE_PRIOR], FORM_DATE);
    expect(blank?.fields.map((field) => field.key)).toContain("observation");
    expect(blank?.message).toMatch(/needs the month and year of this measured performance: "For the month of ___ and year ___"/);

    const noYear = msbCaSubmissionIssue(document, null, [...valuesOf({ ...READY, observation: `Observed: For the month of November and year ___, ${NAME} was below.` }), ...NONE_PRIOR], FORM_DATE);
    expect(noYear?.message).toMatch(/"For the month of November and year ___"/);

    const given = msbCaSubmissionIssue(document, null, [...valuesOf({ ...READY, observation: `Observed: For the month of November and year 2026, ${NAME} was below.` }), ...NONE_PRIOR], FORM_DATE);
    expect(given).toBeNull();
  });
});

describe("MSB_MONTH_YEAR_ASKED_ENABLED off: the 4 Dec behaviour is unchanged", () => {
  it("names the month before the form's date and asks nothing about it", () => {
    const read = readMsbCaFromManagerWords(msbCaDocument(), `MSB CA for ${NAME}\n${SCORES}`, FORM_DATE, NAME);
    expect(read.values.observation).toBe(`Observed: For November 2026, ${NAME} was below the company average on PPTA, LPSVA, UPTA and Spa %.`);
    expect(read.askExactly ?? "").not.toMatch(/month and year/);
    expect(
      msbCaSubmissionIssue(msbCaDocument(), null, [...valuesOf({ ...READY, observation: "Observed: below." }), ...NONE_PRIOR], FORM_DATE),
    ).toBeNull();
  });
});
