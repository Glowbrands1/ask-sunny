import { afterEach, describe, expect, it } from "vitest";

import { checkProposalIsCurrent } from "./proposal-currency";
import { detectTemplateIntent, leadingFormRequest } from "./template-intent";
import { leadingTitleLength, nameAfterTitle, sameNameAfterTitle, withoutLeadingTitle } from "./title-before-name";

/**
 * TITLE_BEFORE_NAME_ENABLED (ported from Ask Bubbles 0b5233f7, 28955d83, bf3f8971; its QA's 17h live test, 11 Nov 2026):
 * the tester's wording, "Corrective action for <frontline title> <name>", with this app's titles; the person is invented.
 */
const FLAG = "TITLE_BEFORE_NAME_ENABLED";
const SAID = "Corrective action for Tanning Consultant Wren Tallis";

afterEach(() => {
  delete process.env[FLAG];
});

/** Create's check of the loop's card for Wren Tallis after `words` (`app/api/forms/instances/route.ts`). */
const createCheck = (words: string, employeeName = "Wren Tallis") =>
  checkProposalIsCurrent({ conversation: [{ role: "user", content: words }], templateKey: "dpoa", employeeName });

describe("TITLE_BEFORE_NAME: Create's check of the card (the loop's path)", () => {
  it.each([SAID, "Create a corrective action for Tanning Consultant Wren Tallis", "Corrective action for TC Wren Tallis", "Corrective action for Salon Director Wren Tallis"])(
    "flag off (as on main): Create refuses the card for Wren Tallis after %j",
    (words) => {
      // Off pins its own flag (QA's off-pins guard, 11 Nov 2026): it must hold once production turns the flag on.
      delete process.env[FLAG];
      expect(createCheck(words)).toMatchObject({ current: false, reason: expect.stringMatching(/out of date: the conversation now says the form is for (?:Tanning Consultant|TC|Director) Wren Tallis, not Wren Tallis/) });
    },
  );

  it.each([SAID, "Create a corrective action for Tanning Consultant Wren Tallis", "Corrective action for TC Wren Tallis", "Corrective action for Salon Director Wren Tallis"])(
    "flag on: Create makes the card for Wren Tallis after %j",
    (words) => {
      process.env[FLAG] = "true";
      expect(createCheck(words)).toEqual({ current: true });
    },
  );

  it("flag on: a title closed by a comma (Gate-Sunny's R02 wording) still makes the card for the name after it", () => {
    process.env[FLAG] = "true";
    expect(createCheck("create a CA for salon director, test employee for violating the standards of conduct", "Test Employee")).toEqual({ current: true });
    expect(createCheck("create a CA for Tanning Consultant, Wren Tallis for violating the standards of conduct")).toEqual({ current: true });
  });

  it("flag on: somebody else after the titled request is still somebody else", () => {
    process.env[FLAG] = "true";
    expect(createCheck(`${SAID}\n`, "Juno Paxton").current).toBe(false);
    expect(checkProposalIsCurrent({
      conversation: [{ role: "user", content: "Corrective action for TC Wren Tallis" }, { role: "user", content: "actually this CA is for Juno Paxton, not Wren Tallis" }],
      templateKey: "dpoa",
      employeeName: "Wren Tallis",
    }).current).toBe(false);
  });
});

describe("TITLE_BEFORE_NAME: the form request's reader", () => {
  it("flag off: the tester's wording is read as a question about corrective action", () => {
    delete process.env[FLAG];
    expect(leadingFormRequest(SAID)).toBeNull();
    expect(detectTemplateIntent(SAID)).not.toEqual({ kind: "explicit", templateKey: "dpoa" });
  });

  it("flag on: the tester's wording asks for the Corrective Action Form, for the name", () => {
    process.env[FLAG] = "true";
    expect(detectTemplateIntent(SAID)).toEqual({ kind: "explicit", templateKey: "dpoa" });
    expect(leadingFormRequest(SAID)).toMatchObject({ templateKey: "dpoa", subject: ["Wren", "Tallis"] });
  });

  it.each([
    ["Tanning Consultant Wren Tallis", "Wren Tallis"],
    ["TC Wren Tallis", "Wren Tallis"],
    ["SDIT Wren Tallis", "Wren Tallis"],
    ["Assistant Salon Director Wren Tallis", "Wren Tallis"],
  ])("flag on: %j is %j", (typed, name) => {
    process.env[FLAG] = "true";
    expect(withoutLeadingTitle(typed)).toBe(name);
  });

  it("flag on: a title with nobody after it, a roster salon's state, or a name with no title is left as typed", () => {
    process.env[FLAG] = "true";
    expect(leadingTitleLength(["Tanning", "Consultants"])).toBe(0);
    expect(leadingTitleLength(["NE", "Kearney"])).toBe(0);
    expect(withoutLeadingTitle("Wren Tallis")).toBe("Wren Tallis");
    expect(detectTemplateIntent("Corrective action for Wren Tallis")).toEqual({ kind: "explicit", templateKey: "dpoa" });
  });

  it("flag off: names are read as before", () => {
    expect(withoutLeadingTitle("Tanning Consultant Wren Tallis")).toBe("Tanning Consultant Wren Tallis");
    expect(detectTemplateIntent("Corrective action for Wren Tallis")).toEqual({ kind: "explicit", templateKey: "dpoa" });
  });
});

describe("TITLE_BEFORE_NAME reads every job title this app prints", () => {
  it("each JOB_TITLES title, and each written short, is a leading title", async () => {
    process.env[FLAG] = "true";
    const { JOB_TITLES } = await import("./proposal");
    for (const said of ["SDIT", "TSD", "DMIT", "FTTC", "ASD", "TC", "SD", "DM", ...JOB_TITLES.map((entry) => entry.title)]) {
      expect(leadingTitleLength([...said.split(" "), "Wren", "Tallis"]), said).toBe(said.split(" ").length);
    }
  });
});

describe("the card's name after the title, and the create check's reading", () => {
  it("flag on: the name after \"for TC\" / \"for Tanning Consultant\" / \"for Salon Director\"", () => {
    process.env[FLAG] = "true";
    expect(nameAfterTitle("Corrective action for TC Wren Tallis")).toBe("Wren Tallis");
    expect(nameAfterTitle("Create a corrective action for Tanning Consultant Wren Tallis, she was late")).toBe("Wren Tallis");
    expect(nameAfterTitle("Corrective action for Salon Director Wren Tallis")).toBe("Wren Tallis");
    expect(nameAfterTitle("Corrective action for Wren Tallis")).toBeNull();
  });

  it("flag on: \"Tanning Consultant Wren Tallis\" (and \"Director Wren Tallis\") is the card's Wren Tallis; another person is not", () => {
    process.env[FLAG] = "true";
    expect(sameNameAfterTitle("Tanning Consultant Wren Tallis", "Wren Tallis", [SAID])).toBe(true);
    expect(sameNameAfterTitle("Director Wren Tallis", "Wren Tallis", ["Corrective action for Salon Director Wren Tallis"])).toBe(true);
    expect(sameNameAfterTitle("Juno Paxton", "Wren Tallis", [SAID])).toBe(false);
    expect(sameNameAfterTitle("Ronan Wren Tallis", "Wren Tallis", ["Corrective action for Ronan Wren Tallis"])).toBe(false);
  });

  it("flag off: nothing", () => {
    expect(nameAfterTitle("Corrective action for TC Wren Tallis")).toBeNull();
    expect(sameNameAfterTitle("Tanning Consultant Wren Tallis", "Wren Tallis", [SAID])).toBe(false);
  });
});

describe("the sibling app's Gate-Bubbles R795T (12 Nov 2026), with this app's titles: an award, a time or an event after a title is nobody", () => {
  it.each([
    "Create a CA for Tanning Consultant Of The Month",
    "Create a CA for Salon Director Of The Year",
    "Create a CA for SDIT Training",
    "Create a CA for DM Visit",
    "Create a CA for SDIT Training Day",
    "Create a CA for TC Monday",
    "Create a CA for DM Approval",
    "Create a CA for Tanning Consultant The New Girl",
  ])("flag on: %j gives no name", (said) => {
    process.env[FLAG] = "true";
    expect(nameAfterTitle(said)).toBeNull();
  });

  it("flag on: \"Tanning Consultant Of The Month\" is left whole, never \"Of The Month\"; a time word after the name never joins it", () => {
    process.env[FLAG] = "true";
    expect(withoutLeadingTitle("Tanning Consultant Of The Month")).toBe("Tanning Consultant Of The Month");
    expect(nameAfterTitle("Corrective action for Tanning Consultant Wren Tallis Today")).toBe("Wren Tallis");
    expect(withoutLeadingTitle("Tanning Consultant Wren Tallis Today")).toBe("Wren Tallis");
  });
});
