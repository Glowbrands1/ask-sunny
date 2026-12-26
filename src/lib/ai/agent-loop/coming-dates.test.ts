import { describe, expect, it } from "vitest";
import { comingDates } from "./dates";

const TODAY = "2026-12-23";
const said = (text: string, today = TODAY) => comingDates([text], today);

describe("comingDates (live QA, 26 Dec 2026)", () => {
  it("the manager's own words: january 4th, said in December, is next January", () =>
    expect(said("testing this output, start date january 4th. , training starts then")).toEqual([{ said: "january 4th", next: "2027-01-04", last: "2026-01-04" }]));
  it("each date once, however it is written", () => expect(comingDates(["start 1/4", "yes, january 4th"], TODAY)).toHaveLength(1));
  it("a date later this year", () => expect(said("follow up december 30", TODAY)).toEqual([{ said: "december 30", next: "2026-12-30", last: "2025-12-30" }]));
  it("said in January, a December date is last month's: not here", () => expect(said("late on 12/30", "2027-01-02")).toEqual([]));
  it.each(["late on 11/10 and 12/22", "no call no show 12/23", "start date january 4 2026", "start 1/4/27", "10-15 minutes late", "make a training plan"])("not here: %s", (text) => expect(said(text)).toEqual([]));
});
