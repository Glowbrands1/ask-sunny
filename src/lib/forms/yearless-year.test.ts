import { describe, expect, it } from "vitest";

import { monthDayToIso, isoDate } from "@/lib/ai/agent-loop/dates";
import { incidentDates } from "@/lib/ai/agent-loop/tools";

import { formDateRangeFromQuestion } from "./chat-form-records";
import { datesInText, extractFormDate } from "./form-date-answer";
import { inCalendarYear, yearForMonthDay } from "./yearless-year";

/**
 * Pau, 15 Dec 2026 (port from Ask Bubbles), in their words: "we are approaching 2027, im concerned when they type in 2027, it would still
 * reference as 2026" — "like if they dont type a year on 2027". A year typed is kept; a month and day with no year is
 * this year's in 2027, and around New Year the nearest such day.
 */

const isos = (text: string, today: string) => datesInText(text, today).map((found) => found.iso);

describe("a year the manager types is kept as typed", () => {
  for (const today of ["2026-12-15", "2027-01-04", "2027-06-01"]) {
    for (const text of ["she was late on 1/5/2027", "she was late on January 5, 2027", "she was late on 1-5-27", "late 1/5/27", "late on 2027-01-05", "late on 01.05.2027"]) {
      it(`${today}: "${text}" is 2027-01-05`, () => {
        expect(isos(text, today)).toEqual(["2027-01-05"]);
      });
    }
  }
});

describe("no year typed, in 2027", () => {
  it('"if they dont type a year on 2027": 3/5 on 6 Mar 2027 is 3/5/2027', () => {
    expect(extractFormDate("she was late on 3/5", "2027-03-06")).toBe("2027-03-05");
    expect(extractFormDate("she was late on march 5", "2027-03-06")).toBe("2027-03-05");
    expect(extractFormDate("she was late on 1/2", "2027-01-04")).toBe("2027-01-02");
  });

  it('on 4 Jan 2027, "late on 12/28" is the December just gone, not December 2027', () => {
    expect(isos("she was late on 12/28", "2027-01-04")).toEqual(["2026-12-28"]);
    expect(isos("she was late on dec 28", "2027-01-04")).toEqual(["2026-12-28"]);
    process.env.WIDER_DATE_READER_ENABLED = "true"; // on in production (production-flags.json)
    expect(isos("she was late on the 28th of december", "2027-01-04")).toEqual(["2026-12-28"]);
    delete process.env.WIDER_DATE_READER_ENABLED;
  });

  it('on 20 Dec 2026, "follow up 1/10" is January 2027', () => {
    expect(isos("follow up 1/10", "2026-12-20")).toEqual(["2027-01-10"]);
  });

  it("away from New Year nothing moves: in October 12/20 is this December and 4/10 this April", () => {
    expect(isos("on 12/20", "2026-10-25")).toEqual(["2026-12-20"]);
    expect(isos("on 4/10", "2026-10-25")).toEqual(["2026-04-10"]);
  });

  it('forms on file "since 12/1" asked on 5 Jan 2027 is since 12/1/2026', () => {
    expect(formDateRangeFromQuestion("show me CAs since 12/1", "2027-01-05")?.from).toBe("2026-12-01");
  });

  it("a reader that passes 1 January only for the year keeps that calendar year (inCalendarYear)", () => {
    expect(yearForMonthDay(10, 1, "2026-01-01")).toBe(2025);
    expect(inCalendarYear(() => yearForMonthDay(10, 1, "2026-01-01"))).toBe(2026);
    expect(inCalendarYear(() => datesInText("late oct 1", "2026-01-01")).map((found) => found.iso)).toEqual(["2026-10-01"]);
  });
});

describe("agent loop: the typed year reaches the card", () => {
  it('"no call no show 1/5/2027" keeps 2027 even when read on 15 Dec 2026', () => {
    const given = incidentDates("no call no show 1/5/2027", null);
    expect(given.map((day) => monthDayToIso(day, "2026-12-15"))).toEqual(["2027-01-05"]);
  });

  it('no year: "late 12/28" on 4 Jan 2027 is 12/28/2026; "late 3/5" on 6 Mar 2027 is 3/5/2027', () => {
    expect(incidentDates("late 12/28", null).map((day) => monthDayToIso(day, "2027-01-04"))).toEqual(["2026-12-28"]);
    expect(incidentDates("late 3/5", null).map((day) => monthDayToIso(day, "2027-03-06"))).toEqual(["2027-03-05"]);
    expect(isoDate("12/20/2027", "2027-01-04")).toBe("2027-12-20");
  });
});
