import { describe, expect, it } from "vitest";

import { judgeCaLevel, type EarlierStep } from "./ca-level-judge";

/*
 * HR, 9 Dec 2026: "I look for that employee's name in my spreadsheet to see, oh, did they have any other corrective
 * actions? … they had one 2 months ago, so what they're submitting as a verbal really should be a written."
 * Every person is invented.
 */
const WHO = "Wrenna Holloway";
const sheetVerbal: EarlierStep = { date: "2026-10-06", level: "verbal", source: "hr_sheet", what: "verbal - late 3 times", location: "Kearney" };
const base = { employee: WHO, formDate: "2026-12-09", sheet: "read" as const, onFile: "read" as const };

describe("the Corrective Action level check (HR, 9 Dec 2026)", () => {
  it('"they had one 2 months ago, so what they\'re submitting as a verbal really should be a written"', () => {
    const check = judgeCaLevel({ ...base, level: "verbal", earlier: [sheetVerbal] });
    expect(check.flag).toBe("Wrenna Holloway had a Verbal Warning on 10/06/2026 (HR's tracking sheet). This form is a Verbal Warning; by the steps it should be a Written Warning.");
    expect(check.expected).toBe("Written Warning");
    expect(check.summary).toBe(check.flag);
  });

  it("a Written after an earlier Verbal is the next step: no flag, and the summary still names the sheet's line", () => {
    const check = judgeCaLevel({ ...base, level: "written", earlier: [sheetVerbal] });
    expect(check.flag).toBeNull();
    expect(check.summary).toContain("had a Verbal Warning on 10/06/2026 (HR's tracking sheet)");
  });

  it("always says what it checked, even with nothing earlier (Pau: \"should always reference to the Sheet\")", () => {
    const check = judgeCaLevel({ ...base, level: "verbal", earlier: [] });
    expect(check.flag).toBeNull();
    expect(check.summary).toBe("Checked HR's tracking sheet and the forms on file: no earlier corrective action for Wrenna Holloway in the last 12 months.");
  });

  it("a Written after an earlier Written goes to leadership and never names a termination", () => {
    const check = judgeCaLevel({ ...base, level: "written", earlier: [{ ...sheetVerbal, level: "written" }] });
    expect(check.flag).toContain("This form is a Written Warning: a step beyond a Written Warning goes through leadership; HR decides.");
    expect(check.flag).not.toMatch(/terminat/i);
  });

  it("a step older than 12 months, an undated line and a Coaching are listed but never counted", () => {
    const check = judgeCaLevel({
      ...base,
      level: "verbal",
      earlier: [
        { ...sheetVerbal, date: "2025-11-30" },
        { ...sheetVerbal, date: null },
        { ...sheetVerbal, level: "coaching", date: "2026-11-01", source: "on_file" },
      ],
    });
    expect(check.flag).toBeNull();
    expect(check.earlier).toHaveLength(3);
    expect(check.earlier.every((step) => !step.counted)).toBe(true);
  });

  it("a form on file counts the same, and the same step on the sheet and on file is one step", () => {
    const onFile: EarlierStep = { date: "2026-10-06", level: "verbal", source: "on_file", what: "Verbal corrective action — finalized 10/06/2026", location: "Kearney" };
    const check = judgeCaLevel({ ...base, level: "verbal", earlier: [sheetVerbal, onFile] });
    expect(check.earlier).toHaveLength(1);
    expect(check.flag).toContain("(on file in the app)");
  });

  it("a step dated after this form is not earlier", () => {
    const check = judgeCaLevel({ ...base, level: "verbal", earlier: [{ ...sheetVerbal, date: "2026-12-10" }] });
    expect(check.flag).toBeNull();
    expect(check.earlier).toHaveLength(0);
  });

  it("no level ticked yet: no flag, the summary says what the next step would be", () => {
    const check = judgeCaLevel({ ...base, level: null, earlier: [sheetVerbal] });
    expect(check.flag).toBeNull();
    expect(check.summary).toContain("The next step would be a Written Warning.");
  });

  it("a sheet that could not be read is said, never read as no history", () => {
    const check = judgeCaLevel({ ...base, sheet: "failed", level: "verbal", earlier: [] });
    expect(check.summary).toContain("HR's tracking sheet (could not be read just now)");
  });

  it("a manager's card (Pau, 11 Dec 2026): the sheet is not theirs, so it is never named; only the forms on file are", () => {
    const onFile: EarlierStep = { date: "2026-12-01", level: "written", source: "on_file", what: "Written corrective action — finalized 12/01/2026", location: "Kearney" };
    const flagged = judgeCaLevel({ ...base, sheet: "not_used", formDate: "2026-12-10", level: "verbal", earlier: [onFile] });
    expect(flagged.flag).toBe(`${WHO} had a Written Warning on 12/01/2026 (on file in the app). This form is a Verbal Warning: a step beyond a Written Warning goes through leadership; HR decides.`);
    const nothing = judgeCaLevel({ ...base, sheet: "not_used", level: "verbal", earlier: [] });
    expect(nothing.summary).toBe(`Checked the forms on file: no earlier corrective action for ${WHO} in the last 12 months.`);
    expect(JSON.stringify([flagged, nothing])).not.toContain("tracking sheet");
  });
});
