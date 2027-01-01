import { describe, expect, it } from "vitest";

import { readExitFacts, waivedNoticeLine, withWaivedNotice } from "./exit-facts";
import { EXIT_OPTION } from "./exit-library";

/* QA on Ask Bubbles production, 1 Jan 2027: notice given, and the company accepted the resignation effective immediately. */
const TODAY = "2026-12-31";
const QA = "last day work was 12/27/2026 she put in a two week notice but we are accepting her resignation effective immediately";
const boxes = (text: string) => {
  const facts = readExitFacts(text, TODAY);
  return [...facts.noticeOptions, ...facts.typeOptions];
};

describe("notice given and accepted effective immediately", () => {
  it.each([
    [QA, "Gave two-week notice; resignation accepted effective immediately."],
    ["she is not finishing her two weeks because we are accepting it effective immediately", "Gave two-week notice; resignation accepted effective immediately."],
    ["He won't work out his 2 week notice, the company accepted his resignation effective today.", "Gave two-week notice; resignation accepted effective immediately."],
    ["gave her 30 day notice on 12/20 and we accepted her notice effective immediately", "Gave 30-day notice; resignation accepted effective immediately."],
    ["She turned in her notice. Her resignation was accepted effective immediately.", "Gave notice; resignation accepted effective immediately."],
  ])("%s", (text, line) => {
    expect(boxes(text)).toEqual([EXIT_OPTION.immediateVoluntary]);
    expect(waivedNoticeLine(text)).toBe(line);
  });

  it.each([
    "she put in a two week notice but did not finish her two weeks",
    "she gave two weeks notice then refused to work her notice, so we accepted her resignation effective immediately",
    "she left before her two weeks were up",
  ])("stays not fulfilled: %s", (text) => {
    expect(boxes(text)).not.toContain(EXIT_OPTION.immediateVoluntary);
    expect(waivedNoticeLine(text)).toBeNull();
  });

  it.each([
    "she put in a two week notice, can we accept her resignation effective immediately?",
    "she put in a two week notice. what happens if we accept her resignation effective immediately",
    "she put in a two week notice and we are not accepting her resignation effective immediately",
    "she put in a two week notice because she accepted it immediately",
    "she put in her two weeks, last day is 1/10",
    /* Review of the pull request, 1 Jan 2027. */
    "She gave two week notice and we accepted her resignation, not immediately but after her notice period",
    "she gave two weeks notice and we accepted her resignation effective immediately after her two weeks",
  ])("states nothing: %s", (text) => {
    expect(boxes(text)).toEqual([]);
    expect(waivedNoticeLine(text)).toBeNull();
  });

  it("says no notice when none was given", () => {
    expect(waivedNoticeLine("she gave no notice and we accepted her resignation effective immediately")).toBeNull();
  });

  it("adds the line after what is there, once", () => {
    const line = "Gave two-week notice; resignation accepted effective immediately.";
    expect(withWaivedNotice("", QA)).toBe(line);
    expect(withWaivedNotice("Moving out of state", QA)).toBe(`Moving out of state. ${line}`);
    expect(withWaivedNotice(`Moving. ${line}`, QA)).toBe(`Moving. ${line}`);
    expect(withWaivedNotice("Moving.", "she put in her two weeks")).toBe("Moving.");
  });
});
