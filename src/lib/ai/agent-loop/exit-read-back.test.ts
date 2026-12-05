import { describe, expect, it } from "vitest";

import { exitDetailLines, exitReadBack, exitReadBackMismatch, withoutUnsavedExitLines } from "./exit-read-back";

/* U22 (port of Ask Bubbles #1034, its QA's round 2, 22 Nov 2026): an exit reply reads back only the lines Create saves. */
describe("exit read-back", () => {
  const readBack = exitReadBack({ dateLines: [], account: "Perpetua messaged back that she was quitting effective immediately.", termination: false });

  it("flags a stated date nobody gave and the account under another field's label", () => {
    const reply = "**Date that notice was given:** 11/14/2026\n\n**Reason for Resignation:** Perpetua messaged back that she was quitting effective immediately.";
    expect(exitReadBackMismatch(reply, readBack)).toHaveLength(2);
    expect(withoutUnsavedExitLines(reply, readBack)).toBe("");
  });

  it("keeps the saved lines, and a date line that states no date", () => {
    const reply = "**Additional Details:** Perpetua messaged back that she was quitting effective immediately.\n\n**Last Day Worked:** not set — you said TBD.";
    expect(exitReadBackMismatch(reply, readBack)).toEqual([]);
  });

  it("on a termination the account is the Reason for Resignation", () => {
    const termination = exitReadBack({ dateLines: ["**Last Day Worked:** November 20, 2026"], account: "No call no show three times.", termination: true });
    expect(exitReadBackMismatch("**Reason for Resignation:** No call no show three times.\n**Last Day Worked:** November 20, 2026", termination)).toEqual([]);
  });
});

/* B6 (port of Ask Bubbles #1036, its QA's live re-run 2, 22 Nov 2026). */
describe("exit read-back: the Details reader's lines, and a turn with no card", () => {
  it("lists the reader's reason and rehire answer under the form's own labels; payroll is left to the card's own check", () => {
    const lines = exitDetailLines({ values: { resignation_reason: "Second job." }, checked: { eligible_for_rehire: ["yes"], payroll_deduction_applicable: ["no"] } }, false);
    expect(lines).toEqual(["**Reason for Resignation:** Second job.", "**Is this employee eligible for rehire?** Yes"]);
  });

  it("reads a rehire answer said as the Details line, with more words, as the saved one", () => {
    const readBack = exitReadBack({ dateLines: [], account: null, termination: false, detailLines: ["**Is this employee eligible for rehire?** Yes"] });
    expect(exitReadBackMismatch("- **Eligible for Rehire:** Yes, as you said.", readBack)).toEqual([]);
    expect(exitReadBackMismatch("- **Eligible for Rehire:** No", readBack)).toHaveLength(1);
  });

  it("with no card this turn, a label anywhere in the line is checked, and the card's date lines are not", () => {
    const reply = "Noted the reason — **Reason for Resignation:** Second job.\n\n- **Last Day Worked:** November 23, 2026\n\nPress **Create draft** when it looks right.";
    expect(exitReadBackMismatch(reply, [], true)).toEqual(['exit field "Reason for Resignation" (Second job.)']);
    expect(withoutUnsavedExitLines(reply, [], true)).toBe("- **Last Day Worked:** November 23, 2026\n\nPress **Create draft** when it looks right.");
  });

});

/*
 * HR (4 Dec 2026), on production 3 Dec: "When [HR] pressed Create, the reason box was empty, so she had to type it herself."
 * The manager's turn "quit because it was an environment in which she felt disrespected and unappreciated." called no tool,
 * and the reply said the field was set with no bold: 'Reason for Resignation: "Felt disrespected and unappreciated," as you
 * said.' The check read only bold labels, so it never went back. A field is read however its name is written.
 */
describe("exit read-back: the field's name however it is written", () => {
  const PRODUCTION = 'Here\'s the Resignation/Exit Form for **Imelda**.\n\nReason for Resignation: "Felt disrespected and unappreciated," as you said.\n\nThe card above is still open; press Create when it looks right, or tell me what to change.';

  it("the production reply, a plain label with no bold, is checked on a turn with no card", () => {
    expect(exitReadBackMismatch(PRODUCTION, [], true)).toEqual(['exit field "Reason for Resignation" (Felt disrespected and unappreciated)']);
    expect(withoutUnsavedExitLines(PRODUCTION, [], true)).toBe("Here's the Resignation/Exit Form for **Imelda**.\n\nThe card above is still open; press Create when it looks right, or tell me what to change.");
  });

  it.each([
    "reason for resignation: second job.",
    "*Reason for Resignation:* Second job.",
    "__Reason for Resignation__: Second job.",
    "**Reason for Resignation**: Second job.",
    "Reason for Resignation — Second job.",
    "Reason for Resignation - Second job.",
    "The Reason for Resignation is now set to second job.",
    "I've set the reason for resignation to second job.",
    "I updated the Reason for Resignation to \"second job\".",
    "- Reason for resignation: Second job",
  ])("%s", (reply) => {
    expect(exitReadBackMismatch(reply, [], true).map((field) => field.replace(/ \(.*$/, ""))).toEqual(['exit field "Reason for Resignation"']);
  });

  it("a field named after the person (\"How <P> resigned\") is the form's own field", () => {
    expect(exitReadBackMismatch("How Imelda resigned: Email.", [], true).map((field) => field.replace(/ \(.*$/, ""))).toEqual(['exit field "How Employee Resigned"']);
  });

  it("the field named in a sentence that sets nothing is no claim", () => {
    for (const reply of ["What is the Reason for Resignation?", "Tell me the reason for resignation and I'll add it.", "The Reason for Resignation field isn't one I can edit directly on this form."]) {
      expect(exitReadBackMismatch(reply, [], true), reply).toEqual([]);
    }
  });

  it("a plain line that matches what the card saves is no mismatch", () => {
    const readBack = exitReadBack({ dateLines: [], account: null, termination: false, detailLines: ["**Reason for Resignation:** Second job."] });
    expect(exitReadBackMismatch("Reason for Resignation: Second job, as you said.", readBack)).toEqual([]);
    expect(exitReadBackMismatch("Reason for Resignation: Better pay.", readBack)).toHaveLength(1);
  });
});

/* QA (23 Nov 2026, nov22-u22-exit-unsaved-lines-twice-left-out): the opening and an unsaved line on one line. */
describe("exit read-back: only the unsaved sentence leaves", () => {
  const readBack = exitReadBack({ dateLines: [], account: "Perpetua messaged back that she was quitting effective immediately.", termination: false });

  it("an unsaved line on the opening's line leaves alone; the opening stays", () => {
    const reply = "**Perpetua Lindqvist** shows as no longer active in Woven; I've used the name as you typed it.\n\nHere's the Resignation/Exit Form for **Perpetua**. **Date that notice was given:** 11/14/2026\n\n**Additional Details:** Perpetua messaged back that she was quitting effective immediately.";
    expect(withoutUnsavedExitLines(reply, readBack)).toBe("**Perpetua Lindqvist** shows as no longer active in Woven; I've used the name as you typed it.\n\nHere's the Resignation/Exit Form for **Perpetua**.\n\n**Additional Details:** Perpetua messaged back that she was quitting effective immediately.");
  });

  it("a bulleted unsaved line leaves whole; the next line stays", () => {
    const reply = "- **Date that notice was given:** 11/14/2026\n- **Additional Details:** Perpetua messaged back that she was quitting effective immediately.";
    expect(withoutUnsavedExitLines(reply, readBack)).toBe("- **Additional Details:** Perpetua messaged back that she was quitting effective immediately.");
  });
});
