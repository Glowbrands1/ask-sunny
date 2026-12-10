import { describe, expect, it } from "vitest";

import { asksToRemoveOnFile, onFileAskShort, priorActionsNowLine } from "./prior-on-file-choice";

/** Pau, 7 Dec 2026: PRIOR_STATED_ONLY_ENABLED and ON_FILE_REMOVE_CLEARS_ENABLED (`prior-on-file-choice.ts`). */
describe("asksToRemoveOnFile", () => {
  it.each([
    "Remove everything listed as on file",
    "remove everything listed as on file",
    "take the on file ones off please",
    "please delete the forms on file from prior actions",
    "get rid of the on file stuff",
    "don't include the on file forms",
  ])("%s → a removal", (said) => expect(asksToRemoveOnFile(said)).toBe(true));

  it.each([
    "she has a written CA on file from 10/12",
    "ca for remy calder, she was late to open on 11/20",
    "remove the policy, it's the wrong one",
    "There's a CA on file. Remove the second sentence of the observation.",
  ])("%s → not a removal", (said) => expect(asksToRemoveOnFile(said)).toBe(false));
});

describe("onFileAskShort", () => {
  it("one form: the short question Pau worded", () => {
    expect(onFileAskShort([{ form: "Corrective Action Form", level: "Written Warning", date: "2026-10-12" }])).toBe("There's also a Written CA from 10/12/2026 on file — add it?");
  });
  it("two forms, one with HR", () => {
    expect(onFileAskShort([{ form: "Corrective Action Form", level: "Verbal Warning", date: "2026-10-12" }, { form: "Coaching Form", withHr: "draft, with HR", date: "2026-09-12" }])).toBe("There's also a Verbal CA from 10/12/2026 and a Coaching Form (draft, with HR) from 09/12/2026 on file — add them?");
  });
});

describe("priorActionsNowLine", () => {
  it("says what is left, or that it is blank", () => {
    expect(priorActionsNowLine("Verbal CA — 11/01/2026")).toBe("I took the forms on file off Prior actions. Prior actions now: Verbal CA — 11/01/2026.");
    expect(priorActionsNowLine(null)).toBe("I took the forms on file off Prior actions. Prior actions is now blank.");
  });
});
