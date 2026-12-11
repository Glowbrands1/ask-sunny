import { describe, expect, it } from "vitest";

import { formAskedOutsideLibrary, withLibraryForms } from "./form-not-in-library";
import { quoteNamesForm } from "./tools";

/*
 * QA, live on the agent loop, 24 Nov 2026: "Draft a vacation request form" → "There's no \"Vacation Request Form\" in the
 * forms library — PTO requests … run through … directly …", and never the forms that exist. Their exact words first.
 */
const TEMPLATES = [
  { name: "Corrective Action Form", shortName: "CA" },
  { name: "Coaching Form", shortName: null },
  { name: "Resignation/Exit Form", shortName: null },
];
const NAMES = TEMPLATES.map((row) => row.name);
const outside = (said: string) => formAskedOutsideLibrary(said, TEMPLATES, quoteNamesForm);

describe("formAskedOutsideLibrary", () => {
  it.each([
    ["Draft a vacation request form", "vacation request form"],
    ["draft a PTO request", "PTO request"],
    ["Draft a vacation request", "vacation request"],
    ["can you make me a time off request form", "time off request form"],
  ])("%s → %s", (said, asked) => {
    expect(outside(said)).toBe(asked);
  });

  it.each([
    "Create a coaching form.",
    "create a coaching document for Remy Calder regarding her missed vacation request",
    "make me a CA for Remy for being late on 11/5",
    "I need an exit form for Remy Calder",
    "Remy Calder quit, do the paperwork",
    "she wants to get a time off request approved",
    "send a request to HR",
  ])("none: %s", (said) => {
    expect(outside(said)).toBeNull();
  });
});

describe("withLibraryForms", () => {
  it("QA's reply gains the list, and says there's no such form once", () => {
    const reply = "There's no \"Vacation Request Form\" in the forms library — PTO requests run through the staff app directly.";
    const out = withLibraryForms(reply, "vacation request form", NAMES);
    expect(out).toBe(`${reply}\n\nThe forms you can create are Corrective Action Form, Coaching Form and Resignation/Exit Form.`);
  });

  it("a reply that does not say it gets one short line", () => {
    expect(withLibraryForms("PTO requests go through the staff app.", "PTO request", NAMES)).toMatch(/\n\nThere's no PTO request form in the forms library\. The forms you can create are .+\.$/);
  });

  it("a reply that already names the forms is kept", () => {
    const reply = "That form isn't in the forms library. The forms you can create are Corrective Action Form, Coaching Form and Resignation/Exit Form. Which one do you want?";
    expect(withLibraryForms(reply, "vacation request form", NAMES)).toBe(reply);
  });
});

/*
 * HR's own chats (Ask Sunny, 25 Nov 2026), audited 8 Dec 2026: "create a transfer form" and "create a transfer form for
 * <P>" were answered "There's no transfer form in the forms library" — the Position Transfer Form is in it. Her exact
 * words (the person invented). FORM_NAME_LAST_WORD_ENABLED: a form answers to its name's last word when no other form
 * in the library has that word.
 */
describe("a form's own last word (FORM_NAME_LAST_WORD_ENABLED)", () => {
  const LIBRARY = [
    ...TEMPLATES,
    { name: "Position Transfer Form", shortName: "Position Transfer" },
    { name: "Demotion Form", shortName: "Demotion" },
    { name: "Policy Review", shortName: null },
    { name: "DMIT EPP — TSD Review", shortName: null },
    { name: "SDIT EPP", shortName: null },
    { name: "TSD EPP", shortName: null },
    { name: "Follow-Up Coaching Form", shortName: null },
  ];
  const outsideOf = (said: string) => formAskedOutsideLibrary(said, LIBRARY, quoteNamesForm);
  const withFlag = (on: boolean, run: () => void) => {
    const before = process.env.FORM_NAME_LAST_WORD_ENABLED;
    process.env.FORM_NAME_LAST_WORD_ENABLED = on ? "1" : "0";
    try { run(); } finally { if (before === undefined) delete process.env.FORM_NAME_LAST_WORD_ENABLED; else process.env.FORM_NAME_LAST_WORD_ENABLED = before; }
  };

  it.each(["create a transfer form", "create a transfer form for Wren Halloway"])("her words, flag on: %s names the Position Transfer Form", (said) => {
    withFlag(true, () => {
      expect(outsideOf(said)).toBeNull();
      expect(quoteNamesForm(said, LIBRARY[3]!, LIBRARY)).toBe(true);
    });
  });

  it("her words, flag off: refused as before", () => {
    withFlag(false, () => expect(outsideOf("create a transfer form")).toBe("transfer form"));
  });

  it("a last word another form shares names neither form", () => {
    withFlag(true, () => {
      expect(quoteNamesForm("create a review form", LIBRARY.find((row) => row.name === "Policy Review")!, LIBRARY)).toBe(false);
      expect(quoteNamesForm("create an epp form", LIBRARY.find((row) => row.name === "SDIT EPP")!, LIBRARY)).toBe(false);
      expect(quoteNamesForm("create a coaching form", LIBRARY.find((row) => row.name === "Follow-Up Coaching Form")!, LIBRARY)).toBe(false);
    });
  });

  it("without the library, only the full names count", () => {
    withFlag(true, () => expect(quoteNamesForm("create a transfer form", LIBRARY[3]!)).toBe(false));
  });

  it("a document the library does not have is still outside it", () => {
    withFlag(true, () => expect(outsideOf("Draft a vacation request form")).toBe("vacation request form"));
  });
});
