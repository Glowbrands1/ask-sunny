import { describe, expect, it } from "vitest";

import { eppFormDate, withoutPastYearNotSaid } from "./epp-form-date";

/** Production chat, 24 Dec 2026: "start date january 4th" is the training's, never the EPP's own date. */
describe("eppFormDate: only a date the manager gives the form itself", () => {
  const date = (text: string) => eppFormDate(text, "2026-12-23");

  it.each([
    "testing this output, start date january 4th. , training will be with juno paxton,",
    "the start date is 1/4/2027",
    "her training date should be 1/4/2027",
    "the follow-up date is 1/20/2027",
    "set the start date to 1/4/2027",
    "training starts 1/4/2027",
    "",
  ])("null (the day it is written): %s", (text) => {
    expect(date(text)).toBeNull();
  });

  it.each([
    ["date the form 12/20/2026", "2026-12-20"],
    ["form date: 12/20/2026", "2026-12-20"],
    ["start date is 1/4/2027, but make the date 12/28/2026", "2026-12-28"],
    ["start date 1/4/2027. the date should be 12/20/2026", "2026-12-20"],
    ["change the form's date to 1/4/2027", "2027-01-04"],
  ])("the form's own: %s", (text, iso) => {
    expect(date(text)).toBe(iso);
  });
});

describe("withoutPastYearNotSaid (live QA, 26 Dec 2026)", () => {
  const TODAY = "2026-12-23";
  const SAID = "testing this output, start date january 4th. ,";
  it.each([
    ["Start date January 4, 2026.", "Start date January 4.", "2027-01-04"],
    ["Start date January 4th, 2026.", "Start date January 4th.", "2027-01-04"],
    ["Start 1/4/2026, all weeks", "Start 1/4, all weeks", "2027-01-04"],
  ])("%s", (account, text, next) => {
    const read = withoutPastYearNotSaid(account, SAID, TODAY);
    expect(read.text).toBe(text);
    expect(read.dates.map((date) => date.next)).toEqual([next]);
  });
  it.each([
    ["Start date January 4, 2027.", SAID],
    ["Start date January 4th.", SAID],
    ["Moved up on January 4, 2026.", "moved up on 1/4/26"],
    ["Moved up on January 4, 2026.", "moved up january 4 2026"],
  ])("kept: %s", (account, said) => expect(withoutPastYearNotSaid(account, said, TODAY)).toEqual({ text: account, dates: [] }));
});
